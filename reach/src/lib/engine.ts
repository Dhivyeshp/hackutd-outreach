import type { Campaign, Contact, Prisma, User } from '@prisma/client';
import { abActive, contentFor, variantFor, type Variant } from './ab';
import { composeEmail } from './compose';
import { AUTO_KINDS, campaignIdFor, type Kind } from './kind';
import { groupOf, STARTERS, starterId } from './logistics';
import { senderOf } from './sender';
import { NEVER_SEND_STAGES } from './stage';
import { prisma } from './db';
import { dueToSend } from './ready';
import { GmailClient, GmailError } from './gmail';
import { DAY_MS, effectiveDailyCap, perMinuteRemaining, remainingToday } from './limits';
import { templateFiles } from './mail-files';
import { buildMime, toBase64Url, type MimeFile } from './mime';
import { batchSize, inSendWindow, planGaps, shareOut } from './scheduler';
import { teamDay } from './stats';
import { globalBounceExceeded, userBounceExceeded } from './safety';
import {
  acquireLease,
  addQuota,
  allowTestSend,
  bounceBaseline,
  kindBounceBaseline,
  resetKindBounceBaseline,
  enforceProjectQuota,
  getGlobalPause,
  raiseAlert,
  releaseLease,
  setGlobalPause,
} from './settings';

/** Gaps (25-45s) + Gmail latency must fit inside the 300s function limit. About 8 sends per organizer per tick. */
const TICK_BUDGET_MS = 265_000;
const LEASE_TTL_MS = 290_000;
const STALE_SENDING_MS = 30 * 60_000;
const HOUR_MS = 3_600_000;
const MAX_CONSECUTIVE_ERRORS = 3;
export const UNCONFIRMED = 'Send state unconfirmed';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface UserTick {
  userId: string;
  sent: number;
  note?: string;
}
export interface TickSummary {
  skipped?: string;
  users: UserTick[];
}

const SPONSOR_DEFAULTS = {
  subject: 'Partnering with HackUTD',
  body: [
    '{{greeting}},',
    '',
    "I'm {{sender_name}} from HackUTD, UT Dallas's student hackathon. We'd love to explore a partnership with {{company}}.",
    '',
    'Would you be open to a quick chat?',
    '',
    'Thanks,',
    '{{sender_name}}',
  ].join('\n'),
  // Sponsor lists are curated by hand, so they do not need a verification column to be sent.
  allowNonValid: true,
};

const DEFAULTS: Record<Kind, Partial<Campaign>> = {
  FACULTY: {},
  SPONSOR: SPONSOR_DEFAULTS,
  // Asking a caterer for a quote is an ordinary email, not a mailing. A lead can still turn the opt-out line on.
  LOGISTICS: { subject: STARTERS.FOOD.subject, body: STARTERS.FOOD.body, allowNonValid: true, footer: false },
};

/** A template row, made the first time anyone needs it. Two people arriving at once both get the same one. */
async function rowFor(id: string, first: Omit<Prisma.CampaignCreateManyInput, 'id'>): Promise<Campaign> {
  const found = await prisma.campaign.findUnique({ where: { id } });
  if (found) return found;
  await prisma.campaign.createMany({ data: { id, ...first }, skipDuplicates: true });
  return prisma.campaign.findUniqueOrThrow({ where: { id } });
}

/** Each kind of outreach has its own template row. */
export async function getCampaign(kind: Kind = 'FACULTY'): Promise<Campaign> {
  return rowFor(campaignIdFor(kind), DEFAULTS[kind]);
}

/** The first email for a kind of vendor, for the POC to finish and send by hand. */
export async function starterFor(category: string): Promise<Campaign> {
  const group = groupOf(category) ?? 'FOOD';
  return rowFor(starterId(group), { ...STARTERS[group], footer: false });
}

type AutoKind = (typeof AUTO_KINDS)[number];
async function loadCampaigns(): Promise<Record<AutoKind, Campaign>> {
  const [FACULTY, SPONSOR] = await Promise.all([getCampaign('FACULTY'), getCampaign('SPONSOR')]);
  return { FACULTY, SPONSOR };
}

export async function pauseUser(user: User, reason: string, until?: Date): Promise<void> {
  await prisma.user.update({
    where: { id: user.id },
    data: { paused: true, pausedReason: reason, pausedUntil: until ?? null, pausedByAdmin: false },
  });
  await raiseAlert('warning', `${user.email} paused: ${reason}`);
}

export async function pauseEveryone(reason: string, cause: 'bounce' | 'gmail'): Promise<void> {
  await setGlobalPause(true, reason, cause);
  await raiseAlert('critical', `AUTOMATIC EMAILS TURNED OFF: ${reason}`);
}

/** Contacts stuck in SENDING (crash mid-send) are never retried: we cannot know if Gmail delivered them. */
async function flagStaleSending(now: Date): Promise<void> {
  await prisma.contact.updateMany({
    where: { status: 'SENDING', updatedAt: { lt: new Date(now.getTime() - STALE_SENDING_MS) } },
    data: { status: 'ERROR', errorNote: `${UNCONFIRMED} (interrupted). Check the Sent folder before retrying.` },
  });
}

async function globalBounceTripped(now: Date): Promise<boolean> {
  const week = new Date(now.getTime() - 7 * DAY_MS);
  const baseline = await bounceBaseline();
  const since = baseline && baseline > week ? baseline : week;
  const [sent, bounced] = await Promise.all([
    prisma.sendLog.count({ where: { result: 'ok', sentAt: { gt: since } } }),
    prisma.contact.count({ where: { status: 'BOUNCED', sentAt: { gt: since } } }),
  ]);
  return globalBounceExceeded({ sent, bounced });
}

export async function runSendTick(now = new Date()): Promise<TickSummary> {
  if (await enforceProjectQuota()) return { skipped: 'project_quota', users: [] };
  if ((await getGlobalPause()).paused) return { skipped: 'global_paused', users: [] };
  if (!(await acquireLease('send', LEASE_TTL_MS))) return { skipped: 'previous_tick_running', users: [] };

  try {
    if (await globalBounceTripped(now)) {
      await pauseEveryone('Total bounce rate above 3% over the last 7 days', 'bounce');
      return { skipped: 'global_bounce', users: [] };
    }
    const campaigns = await loadCampaigns();
    const activeKinds = AUTO_KINDS.filter((k) => campaigns[k].active);
    // Read once a run, and only when something is about to go out.
    const loaded: Partial<Record<Kind, Promise<MimeFile[]>>> = {};
    const filesFor = (k: Kind) => (loaded[k] ??= templateFiles(k));
    if (!activeKinds.length) return { skipped: 'campaign_inactive', users: [] };

    await flagStaleSending(now);
    await prisma.user.updateMany({
      where: { paused: true, pausedUntil: { lte: now } },
      data: { paused: false, pausedReason: null, pausedUntil: null },
    });

    const users = await prisma.user.findMany({
      where: {
        gmailConnected: true,
        paused: false,
        disabled: false,
        encryptedRefreshToken: { not: null },
        contacts: { some: { status: 'QUEUED', kind: { in: activeKinds }, ...dueToSend(now) } },
      },
    });
    const failed = (u: User) => (err: unknown): UserTick => ({ userId: u.id, sent: 0, note: `error: ${err instanceof Error ? err.message : String(err)}` });
    // First who can send at all, so nobody who is paused or done for the day takes a share of the team's limit.
    const plans = await Promise.all(users.map((u) => planForUser(u, activeKinds, now).catch(failed(u))));
    const [team, inFlight] = await Promise.all([teamDay(now), prisma.contact.count({ where: { status: 'SENDING' } })]);
    const share = shareOut(plans.flatMap((p) => ('want' in p ? [{ id: p.user.id, want: p.want, sent: p.dates.length }] : [])), { cap: team.cap, sent: team.sent + inFlight });
    const results = await Promise.all(
      plans.map((p) => {
        if (!('want' in p)) return p;
        const n = share.get(p.user.id)!;
        return n ? sendForUser(p, n, campaigns, now, filesFor).catch(failed(p.user)) : { userId: p.user.id, sent: 0, note: 'team limit' };
      }),
    );
    return { users: results };
  } finally {
    await releaseLease('send');
  }
}

/** Re-check pause flags and the send window between sends, so a pause or the end of the window takes effect mid-batch. */
async function mayContinue(user: User, kind: Kind): Promise<boolean> {
  const [fresh, global, campaign] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { paused: true, disabled: true, pausedKinds: true } }),
    getGlobalPause(),
    getCampaign(kind),
  ]);
  return campaign.active && !!fresh && !fresh.paused && !fresh.disabled && !fresh.pausedKinds.includes(kind) && !global.paused && inSendWindow(new Date(), user.timezone);
}

async function userBouncePaused(user: User): Promise<boolean> {
  const last100 = await prisma.sendLog.findMany({
    where: { userId: user.id, result: 'ok', ...(user.bounceCheckSince ? { sentAt: { gt: user.bounceCheckSince } } : {}) },
    orderBy: { sentAt: 'desc' },
    take: 100,
    select: { contactId: true },
  });
  const bounced = last100.length
    ? await prisma.contact.count({ where: { id: { in: last100.map((l) => l.contactId) }, status: 'BOUNCED' } })
    : 0;
  if (!userBounceExceeded({ sent: last100.length, bounced })) return false;
  await pauseUser(user, `Auto-paused: bounce rate above 3% (${bounced} of last ${last100.length} sends)`);
  return true;
}

/**
 * Bounce rate on this organizer's last 100 sends of one kind. A good faculty list must not hide a bad sponsor list,
 * so each kind is judged alone and only the bad one is paused.
 */
async function kindBouncePaused(user: User, kind: Kind): Promise<boolean> {
  const since = (await kindBounceBaseline(user.id, kind)) ?? user.bounceCheckSince;
  const last100 = await prisma.sendLog.findMany({
    where: { userId: user.id, result: 'ok', contact: { kind }, ...(since ? { sentAt: { gt: since } } : {}) },
    orderBy: { sentAt: 'desc' },
    take: 100,
    select: { contactId: true },
  });
  const bounced = last100.length ? await prisma.contact.count({ where: { id: { in: last100.map((l) => l.contactId) }, status: 'BOUNCED' } }) : 0;
  if (!userBounceExceeded({ sent: last100.length, bounced })) return false;
  await setKindPaused(user, kind, true);
  await raiseAlert(
    'critical',
    `${user.name || user.email}: ${kind.toLowerCase()} emails paused. ${bounced} of the last ${last100.length} bounced. Check the list, then Resume ${kind.toLowerCase()} on their dashboard.`,
  );
  return true;
}

interface Plan {
  user: User;
  kinds: AutoKind[];
  /** Their sends of the last 24 hours. */
  dates: Date[];
  want: number;
}

/** How many this person could send now by their own limits, or why none. */
async function planForUser(user: User, campaignKinds: AutoKind[], now: Date): Promise<Plan | UserTick> {
  // Faculty and sponsors can each be paused on their own, so only send the kinds this person left running.
  const running = campaignKinds.filter((k) => !user.pausedKinds.includes(k));
  const activeKinds: AutoKind[] = [];
  for (const k of running) if (!(await kindBouncePaused(user, k))) activeKinds.push(k);
  if (!activeKinds.length) return { userId: user.id, sent: 0, note: 'paused: all kinds' };
  if (!inSendWindow(now, user.timezone)) return { userId: user.id, sent: 0, note: 'outside window' };
  if (await userBouncePaused(user)) return { userId: user.id, sent: 0, note: 'paused: bounce rate' };

  const logs = await prisma.sendLog.findMany({
    where: { userId: user.id, result: 'ok', sentAt: { gt: new Date(now.getTime() - DAY_MS) } },
    select: { sentAt: true },
  });
  const dates = logs.map((l) => l.sentAt);
  const cap = effectiveDailyCap({ dailyCap: user.dailyCap, rampEnabled: user.rampEnabled, firstSendAt: user.firstSendAt, now });
  const [queued, inFlight] = await Promise.all([
    prisma.contact.count({ where: { assignedToId: user.id, status: 'QUEUED', kind: { in: activeKinds }, ...dueToSend(now) } }),
    prisma.contact.count({ where: { assignedToId: user.id, status: 'SENDING' } }),
  ]);
  const want = batchSize({
    cap,
    remainingDaily: remainingToday(dates, cap, now) - inFlight,
    sentLastHour: dates.filter((d) => now.getTime() - d.getTime() < HOUR_MS).length + inFlight,
    perMinuteRemaining: perMinuteRemaining(dates, now),
    queued,
  });
  return want ? { user, kinds: activeKinds, dates, want } : { userId: user.id, sent: 0, note: 'no allowance' };
}

async function sendForUser({ user, kinds, dates }: Plan, n: number, campaigns: Record<AutoKind, Campaign>, now: Date, filesFor: (k: Kind) => Promise<MimeFile[]>): Promise<UserTick> {
  const batch = await prisma.contact.findMany({
    where: { assignedToId: user.id, status: 'QUEUED', kind: { in: kinds }, ...dueToSend(now) },
    orderBy: { createdAt: 'asc' },
    take: n,
  });
  const gmail = GmailClient.forRefreshToken(user.encryptedRefreshToken!);
  const gaps = planGaps(batch.length, TICK_BUDGET_MS);
  let sent = 0;
  let errors = 0;
  let note: string | undefined;

  try {
    for (let i = 0; i < gaps.length; i++) {
      if (gaps[i]) await sleep(gaps[i]);
      if (i > 0 && !(await mayContinue(user, batch[i].kind))) {
        note = 'stopped: paused or window closed';
        break;
      }
      const outcome = await sendOne(user, batch[i], campaigns[batch[i].kind as AutoKind], gmail, dates, await filesFor(batch[i].kind));
      errors = outcome === 'error' ? errors + 1 : 0;
      if (outcome === 'sent') sent++;
      if (outcome === 'stop' || errors >= MAX_CONSECUTIVE_ERRORS) {
        note = 'stopped';
        break;
      }
    }
  } finally {
    await addQuota(gmail.units);
  }
  return { userId: user.id, sent, note };
}

type Outcome = 'sent' | 'skip' | 'stop' | 'error';

export async function sendOne(user: User, contact: Contact, campaign: Campaign, gmail: GmailClient, recent: Date[], files: readonly MimeFile[] = []): Promise<Outcome> {
  const variant = variantFor(campaign, contact.id, contact.variant);
  // Idempotency: only one tick can flip QUEUED -> SENDING for a contact.
  const claim = await prisma.contact.updateMany({
    where: { id: contact.id, status: 'QUEUED', assignedToId: user.id, ...dueToSend(new Date()) },
    // The version is stored only while a test is running, so results never mix in sends from before it.
    data: { status: 'SENDING', variant: abActive(campaign) ? variant : null },
  });
  if (claim.count === 0) return 'skip';

  // Someone may have marked them Confirmed or Rejected after this was queued (the batch row can be minutes old).
  const fresh = await prisma.contact.findUnique({ where: { id: contact.id }, select: { stage: true } });
  if (!fresh || NEVER_SEND_STAGES.includes(fresh.stage)) {
    await prisma.contact.updateMany({ where: { id: contact.id }, data: { status: 'PENDING', batchId: null } });
    return 'skip';
  }

  if (contact.verification === 'INVALID' || (contact.verification !== 'VALID' && !campaign.allowNonValid)) {
    await prisma.contact.update({
      where: { id: contact.id },
      data: { status: contact.verification === 'INVALID' ? 'INVALID' : 'PENDING', errorNote: 'Not verified as valid' },
    });
    return 'skip';
  }

  if (!contact.email) throw new Error(`Contact ${contact.id} was queued without an address`);
  const email = composeEmail(contentFor(campaign, variant), contact, senderOf(user));
  const raw = toBase64Url(
    buildMime({ fromName: user.name || user.email, fromEmail: user.email, to: contact.email, subject: email.subject, text: email.text, html: email.html, files }),
  );

  let res: { id: string; threadId: string };
  try {
    res = await gmail.send(raw);
  } catch (err) {
    return handleSendError(user, contact, err, recent);
  }
  try {
    await recordSent(user, contact, res);
    return 'sent';
  } catch (err) {
    // Email is out but we could not record it. Leave the contact SENDING (never re-sent) and stop.
    process.stderr.write(`recordSent failed for contact ${contact.id}: ${err instanceof Error ? err.message : String(err)}\n`);
    return 'stop';
  }
}

export async function recordSent(user: User, contact: Contact, res: { id: string; threadId: string }): Promise<void> {
  const sentAt = new Date();
  const write = () =>
    prisma.$transaction([
      prisma.contact.update({
        where: { id: contact.id },
        data: { status: 'SENT', stage: 'REACHED_OUT', sentAt, gmailMessageId: res.id, gmailThreadId: res.threadId, errorNote: null },
      }),
      prisma.sendLog.create({ data: { userId: user.id, contactId: contact.id, sentAt, quotaUnits: 100, result: 'ok' } }),
      prisma.user.updateMany({ where: { id: user.id, firstSendAt: null }, data: { firstSendAt: sentAt } }),
    ]);
  try {
    await write();
  } catch {
    // If the first attempt actually committed, do not write a second SendLog row.
    const cur = await prisma.contact.findUnique({ where: { id: contact.id }, select: { status: true } });
    if (cur?.status === 'SENT') return;
    await write();
  }
}

async function handleSendError(user: User, contact: Contact, err: unknown, recent: Date[]): Promise<Outcome> {
  const kind = err instanceof GmailError ? err.kind : 'other';
  const message = err instanceof Error ? err.message : String(err);
  const requeue = () => prisma.contact.update({ where: { id: contact.id }, data: { status: 'QUEUED' } });

  switch (kind) {
    case 'rate_limit':
      await requeue();
      await pauseUser(user, 'Gmail rate limit; paused 1 hour', new Date(Date.now() + HOUR_MS));
      return 'stop';
    case 'daily_limit': {
      await requeue();
      const oldest = recent.length ? Math.min(...recent.map((d) => d.getTime())) : Date.now();
      await pauseUser(user, 'Gmail daily limit reached', new Date(Math.max(oldest + DAY_MS, Date.now() + HOUR_MS)));
      return 'stop';
    }
    case 'suspicious':
      await requeue();
      await pauseEveryone(`Gmail flagged ${user.email}: ${message}`, 'gmail');
      return 'stop';
    case 'auth':
      await requeue();
      await prisma.user.update({ where: { id: user.id }, data: { gmailConnected: false } });
      await pauseUser(user, 'gmail auth expired');
      return 'stop';
    case 'transient': // Gmail 5xx: not accepted, retry next tick
      await requeue();
      return 'stop';
    case 'ambiguous': // network failure: Gmail may have accepted it, so never auto-retry
      await prisma.contact.update({
        where: { id: contact.id },
        data: { status: 'ERROR', errorNote: `${UNCONFIRMED} (network error: ${message.slice(0, 150)}). Check the Sent folder.` },
      });
      return 'stop';
    default:
      await prisma.$transaction([
        prisma.contact.update({ where: { id: contact.id }, data: { status: 'ERROR', errorNote: message.slice(0, 500) } }),
        prisma.sendLog.create({ data: { userId: user.id, contactId: contact.id, quotaUnits: 100, result: `error: ${message.slice(0, 200)}` } }),
      ]);
      return 'error';
  }
}

/** Pause or resume one kind (faculty or sponsors) for one organizer without touching the other. */
export async function setKindPaused(user: User, kind: Kind, paused: boolean): Promise<void> {
  // Resuming starts a fresh bounce count, otherwise the old bounces would pause the list again straight away.
  if (!paused && user.pausedKinds.includes(kind)) await resetKindBounceBaseline(user.id, kind);
  const rest = user.pausedKinds.filter((k) => k !== kind);
  // Resuming also lifts a pause the person set themselves, never one set by an admin or a safety rule.
  const ownPause = !paused && user.paused && user.pausedReason === 'manual' && !user.pausedByAdmin;
  await prisma.user.update({
    where: { id: user.id },
    data: { pausedKinds: paused ? [...rest, kind] : rest, ...(ownPause ? { paused: false, pausedReason: null, pausedUntil: null } : {}) },
  });
}

/** Send a one-off preview to the organizer's own address. Not logged as outreach; counts toward quota. */
export async function sendTestEmail(user: User, kind: Kind = 'FACULTY'): Promise<void> {
  if (!user.encryptedRefreshToken) throw new GmailError('auth', 'Gmail is not connected');
  if (!(await allowTestSend(user.id))) throw new GmailError('rate_limit', 'Test limit reached (5 per hour)');

  const campaign = await getCampaign(kind);
  const sample = await prisma.contact.findFirst({ where: { assignedToId: user.id, kind }, orderBy: { createdAt: 'asc' } });
  const fallback = kind === 'SPONSOR' ? { name: '', company: 'Example Corp', industry: 'Software' } : { name: 'Jane Smith', uni: 'Example University' };
  // While an A/B test runs, send both versions so you can compare them side by side in your inbox.
  const versions: Variant[] = abActive(campaign) ? ['A', 'B'] : ['A'];
  const files = await templateFiles(kind);
  const gmail = GmailClient.forRefreshToken(user.encryptedRefreshToken);
  try {
    for (const v of versions) {
      const email = composeEmail(contentFor(campaign, v), sample ?? fallback, senderOf(user));
      const raw = toBase64Url(
        buildMime({
          fromName: user.name || user.email,
          fromEmail: user.email,
          to: user.email,
          subject: versions.length > 1 ? `[TEST ${v}] ${email.subject}` : `[TEST] ${email.subject}`,
          text: email.text,
          html: email.html,
          files,
        }),
      );
      await gmail.send(raw);
    }
  } finally {
    await addQuota(gmail.units);
  }
}
