import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { getCampaign } from './engine';
import { HttpError } from './http';
import { AUTO_KINDS, type Kind } from './kind';
import { getGlobalPause } from './settings';

/** Whose sending is about to be switched back on. */
export type Resume = { scope: 'all' } | { scope: 'team'; kind: Kind } | { scope: 'person'; id: string; kind?: Kind };
export interface Waiting {
  /** Emails that start going out as soon as it is resumed. */
  ready: number;
  people: number;
  /** Queued too, but their POC is paused or has no Gmail connected. */
  held: number;
  subjects: { kind: Kind; ready: number; subject: string }[];
  /** Everyone is paused, so nothing goes out until a super admin resumes that as well. */
  allPaused: boolean;
}

/** What one resume would let go. The same rules as the send run. */
export async function waitingFor(r: Resume): Promise<Waiting> {
  const kinds = r.scope === 'team' ? [r.kind] : r.scope === 'person' && r.kind ? [r.kind] : AUTO_KINDS;
  const lists = await Promise.all(
    kinds.map(async (kind) => {
      const campaign = await getCampaign(kind);
      const queued: Prisma.ContactWhereInput = { kind, status: 'QUEUED', ...(r.scope === 'person' && { assignedToId: r.id }) };
      const running = r.scope === 'person' ? {} : { paused: false };
      const kindRunning = r.scope === 'person' && r.kind ? {} : { NOT: { pausedKinds: { has: kind } } };
      const [all, byPoc] = await Promise.all([
        prisma.contact.count({ where: queued }),
        // A paused team stays paused when everyone or one person is resumed.
        r.scope !== 'team' && !campaign.active ? [] : prisma.contact.groupBy({ by: ['assignedToId'], where: { ...queued, assignedTo: { disabled: false, gmailConnected: true, ...running, ...kindRunning } }, _count: true }),
      ]);
      return { kind, subject: campaign.subject, all, ready: byPoc.reduce((n, p) => n + p._count, 0), pocs: byPoc.map((p) => p.assignedToId) };
    }),
  );
  const ready = lists.reduce((n, l) => n + l.ready, 0);
  return {
    ready,
    people: new Set(lists.flatMap((l) => l.pocs)).size,
    held: lists.reduce((n, l) => n + l.all, 0) - ready,
    subjects: lists.filter((l) => l.ready).map(({ kind, ready: n, subject }) => ({ kind, ready: n, subject })),
    allPaused: r.scope !== 'all' && (await getGlobalPause()).paused,
  };
}

/** Stops a resume that would send more than the person was shown, so nobody lets a big queue go without seeing it. */
export async function assertSeen(r: Resume, seen = 0): Promise<void> {
  const { ready } = await waitingFor(r);
  if (ready > seen) throw new HttpError(409, `${ready.toLocaleString('en-US')} emails are waiting and would start going out. Reload SPARK, try again and check the number first`, 'E_CONFIRM');
}
