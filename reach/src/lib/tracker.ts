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
/** Companies often answer weeks or months later, so keep matching replies to older threads. */
const REPLY_WINDOW_DAYS = 270;
/** 500 emails a page. Only a long catch-up gets anywhere near this. */
const MAX_INBOX_PAGES = 20;
/** Replies from before SPARK kept their text: how many to look up per run. */
const MAX_FILL = 30;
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

/** How far back to read the inbox: at least two weeks, or since we last looked, so nothing slips through after a gap. */
export function lookBackTo(contacts: readonly { sentAt: Date | null; lastCheckedAt: Date | null }[], now: Date): Date {
  const usual = now.getTime() - LOOKBACK_DAYS * DAY_MS;
  const gap = Math.min(...contacts.map((c) => (c.lastCheckedAt ?? c.sentAt ?? now).getTime() - DAY_MS));
  return new Date(Math.max(Math.min(usual, gap), now.getTime() - REPLY_WINDOW_DAYS * DAY_MS));
}

async function trackUser(user: User, now: Date): Promise<TrackSummary> {
  const summary: TrackSummary = { userId: user.id, replied: 0, optedOut: 0, bounced: 0 };
  const since = new Date(now.getTime() - REPLY_WINDOW_DAYS * DAY_MS);
  const contacts = await prisma.contact.findMany({
    where: { assignedToId: user.id, status: { in: ['SENT', 'REPLIED'] }, sentAt: { gt: since }, gmailThreadId: { not: null }, email: { not: null } },
    orderBy: [{ lastCheckedAt: { sort: 'asc', nulls: 'first' } }],
    select: { id: true, email: true, gmailThreadId: true, sentAt: true, lastCheckedAt: true },
  });

  const gmail = GmailClient.forRefreshToken(user.encryptedRefreshToken!);
  const errors: string[] = [];
  let looked = false;
  const guard = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (err) {
      errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  try {
    if (contacts.length) {
      await guard('replies', () => trackReplies(user, gmail, contacts.map((c) => ({ ...c, email: c.email! })), lookBackTo(contacts, now), summary, errors));
      looked = !errors.length;
      await guard('older replies', () => fillOldReplies(user, gmail));
    }
    await guard('bounces', () => trackBounces(user, gmail, summary, errors));
  } finally {
    // Only once everything was read. Otherwise the next run looks just as far back again.
    if (looked) {
      await prisma.contact.updateMany({ where: { id: { in: contacts.map((c) => c.id) } }, data: { lastCheckedAt: now } });
    }
    await addQuota(gmail.units);
  }
  if (!errors.length) await recordTracked(user.id, now);
  if (errors.length) summary.note = errors.slice(0, 3).join(' | ');
  return summary;
}

/** One cheap listing of recent mail, matched to our sent threads by threadId. Full fetch only for matches. */
async function trackReplies(user: User, gmail: GmailClient, contacts: TrackedContact[], from: Date, out: TrackSummary, errors: string[]): Promise<void> {
  const byThread = new Map(contacts.map((c) => [c.gmailThreadId!, c]));
  const candidates: { id: string; threadId: string }[] = [];
  // Spam and Trash too: a reply still counts when it was deleted, or landed in Spam, before SPARK saw it.
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_INBOX_PAGES; page++) {
    const res = await gmail.listMessages(`after:${Math.floor(from.getTime() / 1000)} -from:me -in:sent -in:drafts`, 500, pageToken, true);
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

/** The old version noted that someone replied but not what they said. Look that up, and whether it was answered since. */
async function fillOldReplies(user: User, gmail: GmailClient): Promise<void> {
  const blank = await prisma.contact.findMany({
    where: { assignedToId: user.id, status: 'REPLIED', lastReply: '', lastReplyAt: null, gmailThreadId: { not: null }, email: { not: null } },
    select: { id: true, email: true, gmailThreadId: true, answeredAt: true },
    take: MAX_FILL,
  });
  for (const c of blank) {
    const messages = (await gmail.getThread(c.gmailThreadId!)).filter((m) => !m.labelIds?.includes('DRAFT') && !m.labelIds?.includes('TRASH'));
    const theirs = messages.filter((m) => !isFrom(m, user) && !isTeammate(m, c.email!));
    const reply = theirs.filter((m) => !isAutomatic(m)).at(-1) ?? theirs.at(-1);
    if (!reply) continue;
    const at = receivedAt(reply.internalDate);
    const answer = messages.filter((m) => (isFrom(m, user) || isTeammate(m, c.email!)) && receivedAt(m.internalDate) > at).at(-1);
    await prisma.contact.updateMany({
      where: { id: c.id, status: 'REPLIED', lastReplyAt: null },
      data: { lastReply: preview(reply), lastReplyAt: at, repliedAt: at, ...(answer && !c.answeredAt ? { answeredAt: receivedAt(answer.internalDate) } : {}) },
    });
  }
}

/** Notify the POC of what just came in, unless they have since left that team and couldn't open it. */
async function tellAbout(user: User, ids: string[]): Promise<void> {
  const rows = await prisma.contact.findMany({ where: { AND: [{ id: { in: ids }, answeredAt: null }, visibleTo(user)] }, orderBy: { lastReplyAt: 'desc' } });
  // The app may have announced it already, the minute it arrived.
  const told = await prisma.pushNote.findMany({ where: { userId: user.id, tag: { in: rows.map((c) => `contact-${c.id}`) } }, select: { tag: true, createdAt: true } });
  const untold = rows.filter((c) => !told.some((n) => n.tag === `contact-${c.id}` && c.lastReplyAt && n.createdAt >= c.lastReplyAt));
  const answers = untold.map((c): Answer => ({ id: c.id, who: c.company || c.name || c.email || 'Someone', text: c.lastReply }));
  await Promise.all(replyPushes(answers).map((p) => pushTo([user.id], p)));
}

type GmailMessage = Awaited<ReturnType<GmailClient['getMessage']>>;

/** What one message in an outreach thread means for the contact: a reply, an opt-out, a bounce or nothing. True when a person wrote back and it needs an answer. */
async function applyMessage(user: User, msg: GmailMessage, contact: Pick<TrackedContact, 'id' | 'email'>, out: TrackSummary): Promise<boolean> {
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
  if (isTeammate(msg, contact.email)) {
    // Someone else on our side answered, so nobody is waiting any more.
    await prisma.contact.updateMany({ where: { id: contact.id, status: 'REPLIED', answeredAt: null, lastReplyAt: { lt: at } }, data: { answeredAt: at } });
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
      data: { answeredAt: null, lastReplyAt: at, lastReply: preview(msg) },
    });
    return news.count > 0;
  }
}

export const inTrash = (m: GmailMessage) => !!m.labelIds?.includes('TRASH');

/**
 * Read one conversation straight from Gmail, and catch up on anything in it the inbox check hasn't seen yet. Emails deleted
 * one by one are left out, but when all of it is in Trash it is still what was said, so it stays readable.
 */
export async function openThread(user: User, contact: { id: string; email: string; gmailThreadId: string }, gmail: GmailClient): Promise<GmailMessage[]> {
  const all = (await gmail.getThread(contact.gmailThreadId)).filter((m) => !m.labelIds?.includes('DRAFT'));
  const kept = all.filter((m) => !inTrash(m));
  const messages = kept.length ? kept : all;
  const theirs = messages.filter((m) => m.id && !isFrom(m, user));
  const fresh = await filterUnprocessed(theirs.map((m) => m.id!));
  const out: TrackSummary = { userId: user.id, replied: 0, optedOut: 0, bounced: 0 };
  for (const m of theirs.filter((t) => fresh.has(t.id!))) {
    await applyMessage(user, m, contact, out);
    await markProcessed(user.id, m.id!);
  }
  // Answered from Gmail itself: nothing left to do here.
  const last = messages.at(-1);
  if (last && (isFrom(last, user) || isTeammate(last, contact.email))) {
    const at = receivedAt(last.internalDate);
    await prisma.contact.updateMany({ where: { id: contact.id, status: 'REPLIED', answeredAt: null, lastReplyAt: { lte: at } }, data: { answeredAt: at } });
  }
  return messages;
}

export const isFrom = (m: GmailMessage, user: { email: string }) => addressOf(headerValue(m.payload, 'From')) === user.email.toLowerCase();
/** A colleague copied in on the conversation. Not when the contact is one of us too, as in a test. */
export function isTeammate(m: GmailMessage, contactEmail: string): boolean {
  const ours = `@${(process.env.ALLOWED_DOMAIN ?? 'acmutd.co').toLowerCase()}`;
  return !contactEmail.toLowerCase().endsWith(ours) && addressOf(headerValue(m.payload, 'From')).endsWith(ours);
}
const preview = (m: GmailMessage) => stripQuoted(readableText(m.payload)).replace(/\s+/g, ' ').trim().slice(0, 300);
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

/** Standalone DSNs, deleted ones included. Pages until a page has nothing new, so more than 100 bounces in 14 days are still seen. */
async function trackBounces(user: User, gmail: GmailClient, out: TrackSummary, errors: string[]): Promise<void> {
  const q = `from:(mailer-daemon OR postmaster) newer_than:${LOOKBACK_DAYS}d`;
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_BOUNCE_PAGES; page++) {
    const res = await gmail.listMessages(q, BOUNCE_PAGE_SIZE, pageToken, true);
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
