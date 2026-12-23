import { requireUser } from '@/lib/auth';
import { contentFor, variantFor } from '@/lib/ab';
import { composeEmail } from '@/lib/compose';
import { parseKind } from '@/lib/kind';
import { senderOf } from '@/lib/sender';
import { prisma } from '@/lib/db';
import { getCampaign } from '@/lib/engine';
import { handle, ok } from '@/lib/http';
import { getGlobalPause } from '@/lib/settings';
import { allOrganizerStats, remainingForUser } from '@/lib/stats';

export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const kind = parseKind(new URL(req.url).searchParams.get('kind'));
  const [stats, limits, campaign, global, next, ready, toSort, lastAsk] = await Promise.all([
    allOrganizerStats([user.id], new Date(), kind),
    remainingForUser(user),
    getCampaign(kind),
    getGlobalPause(),
    prisma.contact.findFirst({
      where: { assignedToId: user.id, kind, OR: [{ status: 'QUEUED' }, { status: 'PENDING', stage: 'NEW' }] },
      orderBy: [{ status: 'desc' }, { createdAt: 'asc' }],
    }),
    prisma.contact.count({ where: { assignedToId: user.id, kind, status: 'PENDING', stage: 'NEW' } }),
    // Replied, but nobody has said yet whether it was a yes or a no.
    prisma.contact.findMany({
      where: { assignedToId: user.id, kind, status: 'REPLIED', stage: 'REACHED_OUT' },
      orderBy: { repliedAt: { sort: 'desc', nulls: 'last' } },
      take: 20,
      select: { id: true, email: true, name: true, company: true, uni: true, repliedAt: true, gmailThreadId: true },
    }),
    prisma.batch.findFirst({
      where: { createdById: user.id, kind, asked: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      select: { name: true, approval: true, asked: true, approved: true, note: true, decidedAt: true, decidedBy: { select: { name: true, email: true } } },
    }),
  ]);
  const preview = next
    ? { to: next.email, ...composeEmail(contentFor(campaign, variantFor(campaign, next.id, next.variant)), next, senderOf(user)) }
    : null;
  // What the lead said about the latest request, until the next request or two weeks pass. A plain yes needs no notice.
  const answered = lastAsk?.decidedAt && Date.now() - lastAsk.decidedAt.getTime() < 14 * 86_400_000 && (lastAsk.approved < lastAsk.asked || lastAsk.note) ? lastAsk : null;
  return ok({
    answer: answered && { name: answered.name, asked: answered.asked, approved: answered.approved, note: answered.note, by: answered.decidedBy?.name || answered.decidedBy?.email || 'An admin' },
    user: { name: user.name, email: user.email, role: user.role, gmailConnected: user.gmailConnected, paused: user.paused, pausedReason: user.pausedReason, pausedKinds: user.pausedKinds },
    stats: stats.get(user.id),
    limits,
    globalPaused: global.paused ? global.reason : null,
    preview,
    ready,
    toSort,
  });
});
