import type { User } from '@prisma/client';
import { bounceLooksAuthentic, isBounceSender, parseBounceRecipient } from './bounce';
import { prisma } from './db';
import { GmailClient } from './gmail';
import { addressOf, extractText, headerValue, readableText } from './gmail-parse';
import { DAY_MS } from './limits';
import { pushTo, replyPushes, type Answer } from './push';
import { detectOptOut, stripQuoted } from './reply';
import { visibleTo } from './roles';
import { addQuota, enforceProjectQuota, recordTracked } from './settings';

const LOOKBACK_DAYS = 14;
/** Companies often answer weeks later, so keep matching replies to older threads. */
const REPLY_WINDOW_DAYS = 60;
const MAX_CHECKS_PER_USER = 300;
const MAX_INBOX_PAGES = 5;
const BOUNCE_PAGE_SIZE = 100;
const MAX_BOUNCE_PAGES = 5;
/** "Delivery delayed" notices come from mailer-daemon too, but Gmail is still trying. Not a bounce. */
const DELAY_NOTICE = /\(delay\)|delayed|delivery incomplete/i;
const AUTO_REPLY = /out of office|automatic reply|auto[- ]?reply|autoreply|vacation/i;

export interface TrackSummary {
  userId: string;
  replied: number;
  optedOut: number;
  bounced: number;
  note?: string;
}

/** Check one person's inbox right now (the "Check now" button). */
export const trackOne = (user: User): Promise<TrackSummary> => trackUser(user, new Date());

export async function runTrackTick(now = new Date()): Promise<TrackSummary[] | { skipped: string }> {
  if (await enforceProjectQuota()) return { skipped: 'project_quota' };
  const users = await prisma.user.findMany({
    where: { gmailConnected: true, disabled: false, encryptedRefreshToken: { not: null } },
  });
  return Promise.all(
    users.map((u) =>
      trackUser(u, now).catch((err: unknown): TrackSummary => ({
        userId: u.id,
        replied: 0,
        optedOut: 0,
        bounced: 0,
        note: `error: ${err instanceof Error ? err.message : String(err)}`,
      })),
    ),
  );
}

async function filterUnprocessed(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const done = await prisma.processedMessage.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const seen = new Set(done.map((d) => d.id));
  return new Set(ids.filter((id) => !seen.has(id)));
}

const markProcessed = (userId: string, id: string) =>
  prisma.processedMessage.upsert({ where: { id }, update: {}, create: { id, userId } });

type TrackedContact = { id: string; email: string; gmailThreadId: string | null };

async function trackUser(user: User, now: Date): Promise<TrackSummary> {
  const summary: TrackSummary = { userId: user.id, replied: 0, optedOut: 0, bounced: 0 };
  const since = new Date(now.getTime() - REPLY_WINDOW_DAYS * DAY_MS);
  const contacts = await prisma.contact.findMany({
    where: { assignedToId: user.id, status: { in: ['SENT', 'REPLIED'] }, sentAt: { gt: since }, gmailThreadId: { not: null } },
    orderBy: [{ lastCheckedAt: { sort: 'asc', nulls: 'first' } }],
    take: MAX_CHECKS_PER_USER,
  });

  const gmail = GmailClient.forRefreshToken(user.encryptedRefreshToken!);
  const errors: string[] = [];
  const guard = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  try {
    if (contacts.length) await guard('replies', () => trackReplies(user, gmail, contacts, summary, errors));
    await guard('bounces', () => trackBounces(user, gmail, summary, errors));
  } finally {
    // Always advance lastCheckedAt so one poisoned message cannot pin the same 300 contacts forever.
    if (contacts.length) {
      await prisma.contact.updateMany({ where: { id: { in: contacts.map((c) => c.id) } }, data: { lastCheckedAt: now } });
    }
    await addQuota(gmail.units);
  }
  if (!errors.length) await recordTracked(user.id, now);
  if (errors.length) summary.note = errors.slice(0, 3).join(' | ');
  return summary;
}

/** One cheap listing of recent mail, matched to our sent threads by threadId. Full fetch only for matches. */
async function trackReplies(user: User, gmail: GmailClient, contacts: TrackedContact[], out: TrackSummary, errors: string[]): Promise<void> {
  const byThread = new Map(contacts.map((c) => [c.gmailThreadId!, c]));
  const candidates: { id: string; threadId: string }[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_INBOX_PAGES; page++) {
    const res = await gmail.listMessages(`newer_than:${LOOKBACK_DAYS}d -from:me -in:sent -in:drafts`, 500, pageToken);
    for (const m of res.messages) if (m.id && m.threadId && byThread.has(m.threadId)) candidates.push({ id: m.id, threadId: m.threadId });
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }

  const answered: string[] = [];
  const fresh = await filterUnprocessed(candidates.map((c) => c.id));
  for (const cand of candidates.filter((c) => fresh.has(c.id))) {
    try {
      const contact = byThread.get(cand.threadId)!;
      if (await applyMessage(user, await gmail.getMessage(cand.id), contact, out)) answered.push(contact.id);
      await markProcessed(user.id, cand.id);
    } catch (err) {
      errors.push(`message ${cand.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (answered.length) await tellAbout(user, answered);
}

/** Notify the POC of what just came in, unless they have since left that team and couldn't open it. */
async function tellAbout(user: User, ids: string[]): Promise<void> {
  const rows = await prisma.contact.findMany({ where: { AND: [{ id: { in: ids }, answeredAt: null }, visibleTo(user)] }, orderBy: { lastReplyAt: 'desc' } });
  const answers = rows.map((c): Answer => ({ id: c.id, who: c.company || c.name || c.email, text: c.lastReply }));
  await Promise.all(replyPushes(answers).map((p) => pushTo([user.id], p)));
}

type GmailMessage = Awaited<ReturnType<GmailClient['getMessage']>>;

/** What one message in an outreach thread means for the contact: a reply, an opt-out, a bounce or nothing. True when a person wrote back and it needs an answer. */
async function applyMessage(user: User, msg: GmailMessage, contact: Pick<TrackedContact, 'id'>, out: TrackSummary): Promise<boolean> {
  const from = headerValue(msg.payload, 'From');
  const subject = headerValue(msg.payload, 'Subject');
  const text = extractText(msg.payload);
  const at = receivedAt(msg.internalDate);

  if (isBounceSender(from)) {
    if (DELAY_NOTICE.test(subject)) return false;
    // Thread-matched bounce: trust the thread, not any address written in the body.
    if (bounceLooksAuthentic(headerValue(msg.payload, 'Authentication-Results'))) await markBounced(user.id, { id: contact.id }, out, at, msg.snippet);
    return false;
  }
  if (isAutomatic(msg)) return false;

  if (detectOptOut(text) || detectOptOut(subject)) {
    const res = await prisma.contact.updateMany({ where: { id: contact.id, status: { in: ['SENT', 'REPLIED'] } }, data: { status: 'OPTED_OUT', stage: 'REJECTED', repliedAt: at } });
    out.optedOut += res.count;
    return false;
  } else {
    const res = await prisma.contact.updateMany({ where: { id: contact.id, status: 'SENT' }, data: { status: 'REPLIED', repliedAt: at } });
    out.replied += res.count;
    // Every reply, first or later, puts them back on the POC's list unless it is older than the last answer.
    const news = await prisma.contact.updateMany({
      where: { AND: [{ id: contact.id, status: 'REPLIED' }, { OR: [{ answeredAt: null }, { answeredAt: { lt: at } }] }, { OR: [{ lastReplyAt: null }, { lastReplyAt: { lte: at } }] }] },
      data: { answeredAt: null, lastReplyAt: at, lastReply: stripQuoted(readableText(msg.payload)).replace(/\s+/g, ' ').trim().slice(0, 300) },
    });
    return news.count > 0;
  }
}

/** Read one conversation straight from Gmail, and catch up on anything in it the inbox check hasn't seen yet. */
export async function openThread(user: User, contact: { id: string; gmailThreadId: string }, gmail: GmailClient): Promise<GmailMessage[]> {
  const messages = (await gmail.getThread(contact.gmailThreadId)).filter((m) => !m.labelIds?.includes('DRAFT') && !m.labelIds?.includes('TRASH'));
  const theirs = messages.filter((m) => m.id && !isFrom(m, user));
  const fresh = await filterUnprocessed(theirs.map((m) => m.id!));
  const out: TrackSummary = { userId: user.id, replied: 0, optedOut: 0, bounced: 0 };
  for (const m of theirs.filter((t) => fresh.has(t.id!))) {
    await applyMessage(user, m, contact, out);
    await markProcessed(user.id, m.id!);
  }
  // Answered from Gmail itself: nothing left to do here.
  const last = messages.at(-1);
  if (last && isFrom(last, user)) {
    const at = receivedAt(last.internalDate);
    await prisma.contact.updateMany({ where: { id: contact.id, status: 'REPLIED', answeredAt: null, lastReplyAt: { lt: at } }, data: { answeredAt: at } });
  }
  return messages;
}

export const isFrom = (m: GmailMessage, user: { email: string }) => addressOf(headerValue(m.payload, 'From')) === user.email.toLowerCase();
/** Out-of-office notes, delivery reports: not a person writing. */
export const isAutomatic = (m: GmailMessage) =>
  isBounceSender(headerValue(m.payload, 'From')) || headerValue(m.payload, 'Auto-Submitted').toLowerCase().startsWith('auto') || AUTO_REPLY.test(headerValue(m.payload, 'Subject'));

export const receivedAt = (internalDate?: string | null): Date => (Number(internalDate) > 0 ? new Date(Number(internalDate)) : new Date());

async function markBounced(userId: string, where: { id?: string; email?: string }, out: TrackSummary, at: Date, detail?: string | null): Promise<void> {
  const res = await prisma.contact.updateMany({
    where: { ...where, assignedToId: userId, status: { in: ['SENT', 'REPLIED'] } },
    data: { status: 'BOUNCED', bouncedAt: at, errorNote: detail?.trim().slice(0, 300) || 'Bounced (mailer-daemon)' },
  });
  out.bounced += res.count;
}

/** Standalone DSNs. Pages until a page has nothing new, so more than 100 bounces in 14 days are still seen. */
async function trackBounces(user: User, gmail: GmailClient, out: TrackSummary, errors: string[]): Promise<void> {
  const q = `from:(mailer-daemon OR postmaster) newer_than:${LOOKBACK_DAYS}d`;
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_BOUNCE_PAGES; page++) {
    const res = await gmail.listMessages(q, BOUNCE_PAGE_SIZE, pageToken);
    const ids = res.messages.flatMap((m) => (m.id ? [m.id] : []));
    const fresh = await filterUnprocessed(ids);
    for (const id of ids.filter((i) => fresh.has(i))) {
      try {
        const msg = await gmail.getMessage(id);
        if (!DELAY_NOTICE.test(headerValue(msg.payload, 'Subject')) && bounceLooksAuthentic(headerValue(msg.payload, 'Authentication-Results'))) {
          const headers = ['X-Failed-Recipients', 'Final-Recipient'].map((h) => `${h}: ${headerValue(msg.payload, h)}`).join('\n');
          const recipient = parseBounceRecipient(`${headers}\n${extractText(msg.payload)}\n${msg.snippet ?? ''}`, user.email);
          if (recipient) await markBounced(user.id, { email: recipient }, out, receivedAt(msg.internalDate), msg.snippet);
        }
        await markProcessed(user.id, id);
      } catch (err) {
        errors.push(`bounce ${id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    pageToken = res.nextPageToken;
    if (!pageToken || fresh.size === 0) break;
  }
}
