import { z } from 'zod';
import type { SessionUser } from './auth';
import { prisma } from './db';
import { HttpError } from './http';
import { ledKinds, openTo } from './roles';
import { threadId } from './thread-id';

/** Tags people put on emails. */

export const COLORS = 8;
export const labelName = z.string().trim().min(1, 'Give the tag a name').max(30, 'Keep the name under 30 letters').transform((s) => s.replace(/\s+/g, ' '));
export const labelColor = z.number().int().min(0).max(COLORS - 1);
export const target = z.union([z.object({ contactId: z.string().min(1).max(64) }), z.object({ threadId })]);

const gather = (rows: { labelId: string; on: string | null }[]) => {
  const map: Record<string, string[]> = {};
  for (const r of rows) if (r.on) (map[r.on] ??= []).push(r.labelId);
  return map;
};

/** Every tag, and what this person can see it on. */
export async function labelsFor(user: SessionUser) {
  const [labels, contacts, threads] = await Promise.all([
    prisma.label.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, color: true, createdById: true } }),
    prisma.labelled.findMany({ where: { contact: { is: openTo(user) }, contactId: { not: null } }, select: { labelId: true, contactId: true } }),
    prisma.labelled.findMany({ where: { userId: user.id }, select: { labelId: true, threadId: true } }),
  ]);
  return {
    labels: labels.map(({ createdById, ...l }) => ({ ...l, canEdit: createdById === user.id || ledKinds(user).length > 0 })),
    contacts: gather(contacts.map((r) => ({ labelId: r.labelId, on: r.contactId }))),
    threads: gather(threads.map((r) => ({ labelId: r.labelId, on: r.threadId }))),
  };
}

/** "Urgent" and "urgent" are the same tag. */
async function assertFree(name: string, except?: string) {
  if (await prisma.label.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, ...(except ? { id: { not: except } } : {}) }, select: { id: true } })) throw new HttpError(409, `There's already a tag called ${name}`);
}

export async function createLabel(user: SessionUser, name: string) {
  await assertFree(name);
  const count = await prisma.label.count();
  if (count >= 100) throw new HttpError(409, 'There are already 100 tags. Delete some first');
  return prisma.label.create({ data: { name, color: count % COLORS, createdById: user.id }, select: { id: true } });
}

export async function assertEditable(user: SessionUser, id: string) {
  const label = await prisma.label.findUnique({ where: { id } });
  if (!label) throw new HttpError(404, "This tag doesn't exist any more");
  if (label.createdById !== user.id && !ledKinds(user).length) throw new HttpError(403, 'Only whoever made this tag, a team lead or an admin can change it');
}

export async function changeLabel(user: SessionUser, id: string, change: { name?: string; color?: number }) {
  await assertEditable(user, id);
  if (change.name) await assertFree(change.name, id);
  await prisma.label.update({ where: { id }, data: change });
}

export async function putLabel(user: SessionUser, labelId: string, to: z.infer<typeof target>, on: boolean) {
  if (!(await prisma.label.findUnique({ where: { id: labelId }, select: { id: true } }))) throw new HttpError(404, "This tag doesn't exist any more");
  // A conversation with one of your contacts is tagged on the contact, so the team sees the same tags wherever it is opened.
  const contact = await prisma.contact.findFirst({
    where: 'contactId' in to ? { AND: [{ id: to.contactId }, openTo(user)] } : { AND: [{ gmailThreadId: to.threadId, assignedToId: user.id }, openTo(user)] },
    select: { id: true },
  });
  if ('contactId' in to && !contact) throw new HttpError(404, "This contact doesn't exist, or it isn't shared with you");
  const where = contact ? { labelId, contactId: contact.id } : { labelId, userId: user.id, threadId: 'threadId' in to ? to.threadId : '' };
  if (on) await prisma.labelled.createMany({ data: [where], skipDuplicates: true });
  else await prisma.labelled.deleteMany({ where });
}

/** The contacts carrying one tag, newest activity first. The person's own mail is looked up from the ids they already have. */
export const contactsWith = (user: SessionUser, labelId: string) =>
  prisma.contact.findMany({
    where: { AND: [{ labelled: { some: { labelId } } }, openTo(user)] },
    orderBy: [{ lastReplyAt: { sort: 'desc', nulls: 'last' } }, { sentAt: { sort: 'desc', nulls: 'last' } }],
    take: 200,
    select: { id: true, email: true, name: true, company: true, uni: true, title: true, stage: true, notes: true, lastReply: true, lastReplyAt: true, sentAt: true },
  });
