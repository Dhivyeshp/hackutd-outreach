import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import { HttpError } from './http';
import type { Kind } from './kind';
import { assertLead, canLead, type Ranked } from './roles';

/** A POC's emails wait for their team's lead. The lead's own sends for that team go straight out. */
export const needsApproval = (campaign: { needsApproval: boolean }, user: Ranked, kind: Kind) => campaign.needsApproval && !canLead(user, kind);

const FROM_DRAFTS = 'From review drafts';

/** Locks the request, so adding to it and deciding on it can never overlap. */
const lockWaiting = async (tx: Prisma.TransactionClient, id: string) =>
  (await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Batch" WHERE "id" = ${id} AND "approval" = 'WAITING' FOR UPDATE`).length > 0;

/** Drafts are approved a few at a time, so they pile into one open request instead of one per click. */
export async function askForApproval(userId: string, kind: Kind, where: Prisma.ContactWhereInput): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const open = await tx.batch.findFirst({ where: { createdById: userId, kind, approval: 'WAITING', name: FROM_DRAFTS, contacts: { some: { status: 'IN_REVIEW' } } }, select: { id: true } });
    const batchId = open && (await lockWaiting(tx, open.id)) ? open.id : (await tx.batch.create({ data: { kind, name: FROM_DRAFTS, createdById: userId, approval: 'WAITING' } })).id;
    const { count } = await tx.contact.updateMany({ where, data: { status: 'IN_REVIEW', batchId, errorNote: null } });
    if (!count) throw new HttpError(409, 'Those emails already moved on. Reload to see where they are.', 'E_NOTHING_TO_SEND');
    await tx.batch.update({ where: { id: batchId }, data: { asked: { increment: count } } });
    return count;
  });
}

/** Split what is really waiting by what the lead decided. Anything they never saw is reported, not approved. */
export function sortDecision(waiting: readonly string[], approve: readonly string[], leaveOut: readonly string[]) {
  const yes = new Set(approve);
  const no = new Set(leaveOut);
  return {
    send: waiting.filter((id) => yes.has(id) && !no.has(id)),
    back: waiting.filter((id) => no.has(id)),
    unseen: waiting.filter((id) => !yes.has(id) && !no.has(id)),
  };
}

export async function decide(o: { batchId: string; lead: Ranked & { id: string }; approve: string[]; leaveOut: string[]; note: string }): Promise<{ sent: number; back: number; askedBy: string | null }> {
  const batch = await prisma.batch.findUnique({ where: { id: o.batchId }, select: { kind: true, createdById: true } });
  if (!batch) throw new HttpError(404, 'That request no longer exists');
  assertLead(o.lead, batch.kind);
  return prisma.$transaction(async (tx) => {
    if (!(await lockWaiting(tx, o.batchId))) throw new HttpError(409, 'Someone already decided on this one', 'E_DECIDED');
    const waiting = await tx.contact.findMany({ where: { batchId: o.batchId, status: 'IN_REVIEW' }, select: { id: true } });
    const { send, back, unseen } = sortDecision(waiting.map((c) => c.id), o.approve, o.leaveOut);
    if (unseen.length) throw new HttpError(409, 'More emails were added since you opened this. Have another look first.', 'E_CHANGED');
    const queued = await tx.contact.updateMany({ where: { id: { in: send }, status: 'IN_REVIEW' }, data: { status: 'QUEUED' } });
    const returned = await tx.contact.updateMany({ where: { id: { in: back }, status: 'IN_REVIEW' }, data: { status: 'PENDING', batchId: null, variant: null } });
    await tx.batch.update({
      where: { id: o.batchId },
      data: { approval: queued.count ? 'APPROVED' : 'REJECTED', approved: queued.count, note: o.note, decidedById: o.lead.id, decidedAt: new Date() },
    });
    return { sent: queued.count, back: returned.count, askedBy: batch.createdById };
  });
}
