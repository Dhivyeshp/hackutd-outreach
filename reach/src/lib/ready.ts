import type { Prisma, User } from '@prisma/client';
import { prisma } from './db';
import { HttpError } from './http';
import { DEFAULT_TZ, inSendWindow, localHour } from './scheduler';

const STEP_MS = 15 * 60_000;
const FURTHEST_MS = 60 * 86_400_000;

/** Emails whose time has come: no time was set, or it has passed. */
export const dueToSend = (now: Date): Prisma.ContactWhereInput => ({ OR: [{ batchId: null }, { batch: { sendAt: null } }, { batch: { sendAt: { lte: now } } }] });

/** The next time it turns this hour. */
function next(hour: number, now: Date, timeZone: string): Date {
  let t = Math.ceil((now.getTime() + 1) / STEP_MS) * STEP_MS;
  while (!(localHour(new Date(t), timeZone) === hour && localHour(new Date(t - STEP_MS), timeZone) !== hour)) t += STEP_MS;
  return new Date(t);
}
/** The next 8am where this person is. Before 8am that is today. */
export const nextMorning = (now: Date, timeZone: string) => next(8, now, timeZone);

/** What the arrow beside Send offers, like Gmail's: the next morning, the next afternoon and Monday. */
export function quickTimes(now: Date, timeZone: string): { label: string; at: Date }[] {
  const day = (d: Date) => new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long' }).format(d);
  const morning = nextMorning(now, timeZone);
  const afternoonOf = (d: Date) => new Date(d.getTime() + 5 * 3_600_000);
  // At 9am the next morning is tomorrow, but this afternoon is still ahead.
  const today = afternoonOf(new Date(morning.getTime() - 86_400_000));
  const afternoon = today > now ? today : afternoonOf(morning);
  const name = (d: Date, part: string) => (day(d) === day(now) ? `This ${part}` : `Tomorrow ${part}`);
  let monday = morning;
  while (day(monday) !== 'Monday') monday = nextMorning(monday, timeZone);
  return [
    { label: name(morning, 'morning'), at: morning },
    { label: name(afternoon, 'afternoon'), at: afternoon },
    ...(monday > morning ? [{ label: 'Monday morning', at: monday }] : []),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** For snoozing: the same, and later today while there is an hour or more to go. In Central time, when the job that brings them back runs. */
export function snoozeTimes(now: Date): { label: string; at: Date }[] {
  const evening = next(18, now, DEFAULT_TZ);
  const day = (d: Date) => d.toLocaleDateString('en-US', { timeZone: DEFAULT_TZ });
  const today = day(evening) === day(now) && evening.getTime() - now.getTime() >= 3_600_000;
  return [...quickTimes(now, DEFAULT_TZ), ...(today ? [{ label: 'Later today', at: evening }] : [])].sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Why a chosen time can't be used, or null. */
export function badTime(at: Date, now: Date, timeZone: string): string | null {
  if (at.getTime() <= now.getTime()) return 'That time has already passed';
  if (at.getTime() - now.getTime() > FURTHEST_MS) return 'Pick a time in the next 60 days';
  // The last run of the day is at 6:45.
  return inSendWindow(at, timeZone) && inSendWindow(new Date(at.getTime() + STEP_MS - 1), timeZone) ? null : 'Pick a time between 8am and 6:45pm';
}

/** What a lead approved for this person that they haven't sent yet, or that is set for later. A lead's yes leaves the emails IN_REVIEW, so nothing can go before its POC says when. */
export const readyFor = (userId: string, now: Date) =>
  ({ approval: 'APPROVED', OR: [{ contacts: { some: { assignedToId: userId, status: 'IN_REVIEW' } } }, { sendAt: { gt: now }, contacts: { some: { assignedToId: userId, status: 'QUEUED' } } }] }) satisfies Prisma.BatchWhereInput;

/** The POC sends what was approved, now or at a time. Also moves one that is already set for later. */
export async function release(user: User, batchId: string, when: 'now' | Date, now = new Date()): Promise<number> {
  if (!user.gmailConnected) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  const wrong = when === 'now' ? (inSendWindow(now, user.timezone) ? null : 'Emails go out between 8am and 7pm. Set them for the morning instead') : badTime(when, now, user.timezone);
  if (wrong) throw new HttpError(400, wrong, 'E_BAD_TIME');
  return prisma.$transaction(async (tx) => {
    const batch = await tx.batch.findFirst({ where: { AND: [{ id: batchId }, readyFor(user.id, now)] }, select: { sendAt: true } });
    const later = !!batch?.sendAt && batch.sendAt > now;
    const { count } = batch ? await tx.contact.updateMany({ where: { batchId, assignedToId: user.id, status: { in: later ? ['IN_REVIEW', 'QUEUED'] : ['IN_REVIEW'] } }, data: { status: 'QUEUED', errorNote: null } }) : { count: 0 };
    if (!count) throw new HttpError(409, 'Those emails already moved on. Reload to see where they are', 'E_NOTHING_TO_SEND');
    await tx.batch.update({ where: { id: batchId }, data: { sendAt: when === 'now' ? null : when } });
    return count;
  });
}
