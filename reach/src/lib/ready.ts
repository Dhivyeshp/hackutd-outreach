import type { Prisma, User } from '@prisma/client';
import { prisma } from './db';
import { HttpError } from './http';
import { inSendWindow, localHour } from './scheduler';

const STEP_MS = 15 * 60_000;
const FURTHEST_MS = 60 * 86_400_000;

/** Emails whose time has come: no time was set, or it has passed. */
export const dueToSend = (now: Date): Prisma.ContactWhereInput => ({ OR: [{ batchId: null }, { batch: { sendAt: null } }, { batch: { sendAt: { lte: now } } }] });

/** The next 8am where this person is. Before 8am that is today. */
export function nextMorning(now: Date, timeZone: string): Date {
  let t = Math.ceil((now.getTime() + 1) / STEP_MS) * STEP_MS;
  while (!(localHour(new Date(t), timeZone) === 8 && localHour(new Date(t - STEP_MS), timeZone) !== 8)) t += STEP_MS;
  return new Date(t);
}

/** Why a chosen time can't be used, or null. */
export function badTime(at: Date, now: Date, timeZone: string): string | null {
  if (at.getTime() <= now.getTime()) return 'That time has already passed';
  if (at.getTime() - now.getTime() > FURTHEST_MS) return 'Pick a time in the next 60 days';
  return inSendWindow(at, timeZone) ? null : 'Emails go out between 8am and 7pm. Pick a time in between';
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
