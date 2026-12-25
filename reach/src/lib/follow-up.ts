import type { Prisma } from '@prisma/client';
import { DAY_MS } from './limits';

export const FOLLOW_UP_DAYS = 5;
export const MAX_FOLLOW_UPS = 2;

export interface FollowUpState {
  status: string;
  stage: string;
  sentAt: Date | null;
  followedUpAt: Date | null;
  followUps: number;
  gmailThreadId: string | null;
}

/** When the next follow-up is due, or null when there shouldn't be one: they answered, it was closed, or two went out already. */
export function followUpDue(c: FollowUpState): Date | null {
  const last = c.followedUpAt ?? c.sentAt;
  if (c.status !== 'SENT' || c.stage !== 'REACHED_OUT' || !c.gmailThreadId || !last || c.followUps >= MAX_FOLLOW_UPS) return null;
  return new Date(last.getTime() + FOLLOW_UP_DAYS * DAY_MS);
}

/** The same rule as a query, minus the ones put off for later. */
export function dueNow(now: Date): Prisma.ContactWhereInput {
  const before = new Date(now.getTime() - FOLLOW_UP_DAYS * DAY_MS);
  return {
    status: 'SENT',
    stage: 'REACHED_OUT',
    gmailThreadId: { not: null },
    followUps: { lt: MAX_FOLLOW_UPS },
    AND: [
      { OR: [{ followedUpAt: { lte: before } }, { followedUpAt: null, sentAt: { lte: before } }] },
      { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] },
    ],
  };
}

/** Replies to deal with: not answered yet, or answered but nobody said how it went. */
export const REPLIES_WAITING: Prisma.ContactWhereInput = {
  status: 'REPLIED',
  OR: [{ stage: 'REACHED_OUT' }, { answeredAt: null, stage: { in: ['INTERESTED', 'CONFIRMED', 'GHOSTED', 'NEW'] } }],
};
