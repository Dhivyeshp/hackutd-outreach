import type { User } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { GmailError, type GmailClient } from './gmail';
import { headerValue } from './gmail-parse';
import { HttpError } from './http-error';
import { stateOf } from './mail-actions';
import { pushTo, type Push } from './push';
import { badTime } from './ready';
import { DEFAULT_TZ } from './scheduler';
import { getSetting } from './settings';
import { eachThread, type Outcome } from './tidy';

/**
 * Gmail lets nobody else snooze, so SPARK takes the conversation out of the inbox, remembers when it should be back, and the
 * send job puts it back. One `Setting` for each person who has something snoozed, and none for everyone else.
 */
export interface Nap {
  id: string;
  /** When it comes back, and when it was put away, in milliseconds. */
  at: number;
  since: number;
  /** They were told it can't come back until they connect Gmail again. */
  told?: true;
}
const naps = z.array(z.object({ id: z.string(), at: z.number(), since: z.number(), told: z.literal(true).optional() }));

export const MOST = 100;
const TRIES = 8;
const GIVE_UP_MS = 7 * 86_400_000;
/** Something that arrives while it is being put away goes with it, so it doesn't count as an answer. */
const SETTLING_MS = 60_000;
const PREFIX = 'snoozed:';

function read(value: string | null): Nap[] {
  try {
    return naps.parse(JSON.parse(value ?? '[]'));
  } catch {
    return [];
  }
}
export const napsOf = async (userId: string): Promise<Nap[]> => read(await getSetting(PREFIX + userId)).sort((a, b) => a.at - b.at);

/** Only writes over what it read. When someone else was first it reads again, so two changes at once both count. */
async function change(userId: string, how: (list: Nap[]) => Nap[]): Promise<void> {
  const key = PREFIX + userId;
  for (let i = 0; i < TRIES; i++) {
    const seen = await getSetting(key);
    const next = how(read(seen));
    const value = JSON.stringify(next);
    if (value === (seen ?? '[]')) return;
    const { count } = seen === null ? await prisma.setting.createMany({ data: [{ key, value }], skipDuplicates: true }) : next.length ? await prisma.setting.updateMany({ where: { key, value: seen }, data: { value } }) : await prisma.setting.deleteMany({ where: { key, value: seen } });
    if (count) return;
    await new Promise((r) => setTimeout(r, Math.random() * 40 * (i + 1)));
  }
  throw new HttpError(409, 'Something else changed your snoozed emails just now. Try again');
}

/** Stops waiting for these, wherever they are now. */
export const forget = (userId: string, ids: readonly string[]) => change(userId, (list) => list.filter((n) => !ids.includes(n.id)));

export async function snooze(user: User, ids: readonly string[], at: Date): Promise<Outcome> {
  const now = new Date();
  const wrong = badTime(at, now, DEFAULT_TZ);
  if (wrong) throw new HttpError(400, `${wrong}${wrong.includes('6:45') && user.timezone !== DEFAULT_TZ ? ' Central time' : ''}`, 'E_BAD_TIME');
  // Remembered first. The other way around, a crash in between would leave it out of the inbox for good, while one that never
  // left is simply still there when its time comes.
  let had: Nap[] = [];
  await change(user.id, (list) => {
    had = list.filter((n) => ids.includes(n.id));
    const next = [...list.filter((n) => !ids.includes(n.id)), ...[...new Set(ids)].map((id) => ({ id, at: at.getTime(), since: now.getTime() + SETTLING_MS }))];
    if (next.length > MOST) throw new HttpError(409, `You can have ${MOST} conversations snoozed at once`);
    return next;
  });
  try {
    return await eachThread(user, ids, (gmail, id) => gmail.modifyThread(id, { remove: ['INBOX'] }));
  } catch (e) {
    // Gmail didn't touch any of them.
    if (cantReach(e)) await change(user.id, (list) => [...list.filter((n) => !ids.includes(n.id)), ...had]);
    throw e;
  }
}

type Thread = Awaited<ReturnType<GmailClient['getThreadHeaders']>>;
/** Still where it was put. Not when they wrote back, which returned it to the inbox by itself, or it was deleted or moved. */
export function stillAway(t: Thread, since: number): boolean {
  const messages = t.messages ?? [];
  const answered = messages.some((m) => Number(m.internalDate) > since && !m.labelIds?.some((l) => l === 'SENT' || l === 'DRAFT' || l === 'TRASH'));
  return messages.length > 0 && stateOf(messages).place === 'archive' && !answered;
}

/** Nothing SPARK can do until they connect Gmail again. */
const cantReach = (e: unknown) => e instanceof HttpError && ['E_GMAIL_SCOPE', 'E_GMAIL_NOT_CONNECTED', 'E_GMAIL_AUTH'].includes(e.code);

const EACH = 3;
/** Gmail keeps it at its old place in the inbox, which can be far down, so say that it's there. */
export function backPushes(back: readonly { id: string; subject: string }[]): Push[] {
  if (back.length > EACH) return [{ title: `${back.length} snoozed emails are back`, body: back.slice(0, EACH).map((b) => b.subject).join(', '), url: '/', tag: 'snoozed' }];
  return back.map((b) => ({ title: 'Back in your inbox', body: b.subject, url: `/mail/${b.id}`, tag: `mail-${b.id}` }));
}

async function wake(user: User, due: readonly Nap[], now: number): Promise<{ back: number; failed: number }> {
  const back: { id: string; subject: string }[] = [];
  const since = new Map(due.map((n) => [n.id, n.since]));
  let failed: string[];
  let lost = false;
  try {
    ({ failed } = await eachThread(user, [...since.keys()], async (gmail, id) => {
      const t = await gmail.getThreadHeaders(id).catch((e: unknown) => {
        // Deleted for good.
        if (e instanceof GmailError && /not found/i.test(e.message)) return null;
        throw e;
      });
      if (!t || !stillAway(t, since.get(id)!)) return;
      await gmail.modifyThread(id, { add: ['INBOX', 'UNREAD'] });
      back.push({ id, subject: headerValue(t.messages?.[0]?.payload, 'Subject') || '(no subject)' });
    }));
  } catch (e) {
    const done = new Set(back.map((b) => b.id));
    failed = [...since.keys()].filter((id) => !done.has(id));
    lost = cantReach(e);
  }
  const tell = lost && due.some((n) => !n.told);
  // The rest are tried again next time, but not for ever. Only the ones looked at: it may have been snoozed again meanwhile.
  const looked = new Map(due.map((n) => [n.id, n.at]));
  const over = (n: Nap) => !failed.includes(n.id) || n.at < now - GIVE_UP_MS;
  await change(user.id, (list) => list.flatMap((n) => (looked.get(n.id) !== n.at ? [n] : over(n) ? [] : [lost ? { ...n, told: true as const } : n])));
  for (const p of backPushes(back)) await pushTo([user.id], p);
  if (tell) await pushTo([user.id], { title: "Snoozed emails can't come back yet", body: 'Connect Gmail once more and they return to your inbox. Until then they are in All mail.', url: '/?box=snoozed', tag: 'snoozed' });
  return { back: back.length, failed: failed.length };
}

/** Everything whose time has come. When nobody snoozed anything this is one small look at the database. */
export async function wakeDue(now = new Date()): Promise<{ back: number; failed: number }> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: PREFIX } } });
  const due = new Map(rows.map((r) => [r.key.slice(PREFIX.length), read(r.value).filter((n) => n.at <= now.getTime())] as const).filter(([, list]) => list.length));
  const total = { back: 0, failed: 0 };
  if (!due.size) return total;
  const users = await prisma.user.findMany({ where: { id: { in: [...due.keys()] }, disabled: false } });
  // Whoever left has no Gmail here any more, so there is nothing to wait for.
  const left = [...due.keys()].filter((id) => !users.some((u) => u.id === id));
  if (left.length) await prisma.setting.deleteMany({ where: { key: { in: left.map((id) => PREFIX + id) } } });
  // One person's trouble never holds up the others.
  await Promise.all(
    users.map(async (user) => {
      try {
        const done = await wake(user, due.get(user.id)!, now.getTime());
        total.back += done.back;
        total.failed += done.failed;
      } catch (e) {
        process.stderr.write(`snoozed emails: ${e instanceof Error ? e.message : String(e)}\n`);
      }
    }),
  );
  return total;
}
