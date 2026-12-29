import { after } from 'next/server';
import { requireUser, type SessionUser } from '@/lib/auth';
import { taggedIds, whoToTell } from '@/lib/chat';
import { attach, fileInfo, inShort, messageBody } from '@/lib/chat-files';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import type { Kind } from '@/lib/kind';
import { liveFor, nudge } from '@/lib/live';
import { pingTeam } from '@/lib/ping';
import { pushTo } from '@/lib/push';
import { openTo, peopleOn, visibleTo } from '@/lib/roles';

type Ctx = { params: Promise<{ id: string }> };

async function openContact(user: SessionUser, ctx: Ctx) {
  const c = await prisma.contact.findFirst({ where: { AND: [{ id: (await ctx.params).id }, openTo(user)] }, select: { id: true, kind: true, email: true, company: true, uni: true, name: true, assignedToId: true } });
  if (!c) throw new HttpError(404, "This contact doesn't exist, or it isn't shared with you");
  return c;
}
/** Who can be tagged: the contact's team and admins, since nobody else may open it. */
const team = async (kind: Kind) => (await prisma.user.findMany({ where: peopleOn(kind), orderBy: { name: 'asc' }, select: { id: true, name: true, email: true } })).map((u) => ({ id: u.id, name: u.name || u.email }));

/** The team's chat about one contact. Opening it marks its messages as read for this person. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const c = await openContact(user, ctx);
  const [comments, people] = await Promise.all([
    prisma.comment.findMany({ where: { contactId: c.id }, orderBy: { createdAt: 'desc' }, take: 200, include: { author: { select: { name: true, email: true } }, files: fileInfo } }),
    team(c.kind),
    !user.viewed && prisma.notice.updateMany({ where: { contactId: c.id, userId: user.id, readAt: null }, data: { readAt: new Date() } }),
  ]);
  return ok({
    live: liveFor('contact', c.id),
    people,
    comments: comments.reverse().map((m) => ({ id: m.id, body: m.body, files: m.files, at: m.createdAt, by: m.author?.name || m.author?.email || 'Someone who left', mine: m.authorId === user.id })),
  });
});

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const c = await openContact(user, ctx);
  const { body, files } = await parseBody(req, messageBody);
  const [people, before] = await Promise.all([team(c.kind), prisma.comment.findMany({ where: { contactId: c.id, authorId: { not: null } }, distinct: ['authorId'], select: { authorId: true } })]);
  const tagged = taggedIds(body, people);
  const tell = whoToTell({ authorId: user.id, tagged, pocId: c.assignedToId, talking: before.map((b) => b.authorId!) });

  // Someone who was POC here before and has since been moved off, or left the team, can't open it, so don't point them at it.
  const users = await prisma.user.findMany({ where: { id: { in: tell.map((t) => t.userId) }, disabled: false } });
  const reach = await Promise.all(users.map(async (u) => ({ id: u.id, can: !!(await prisma.contact.findFirst({ where: { AND: [{ id: c.id }, openTo(u)] }, select: { id: true } })) })));
  const able = new Set(reach.filter((r) => r.can).map((r) => r.id));
  const sent = await prisma.$transaction(async (tx) => {
    const m = await tx.comment.create({
      data: { contactId: c.id, authorId: user.id, body, notices: { create: tell.filter((t) => t.tagged || able.has(t.userId)).map((t) => ({ ...t, contactId: c.id })) } },
    });
    await attach(tx, user.id, files, { commentId: m.id });
    return tx.chatFile.findMany({ where: { commentId: m.id }, ...fileInfo });
  });
  const by = user.name || user.email;
  const about = c.company || c.uni || c.name || c.email || 'a contact';
  const push = { body: inShort(body, sent), url: `/c/${c.id}`, tag: `chat-${c.id}` };
  const heard = tell.filter((t) => able.has(t.userId));
  after(() =>
    Promise.all([
      nudge('contact', c.id, user.id),
      pushTo(heard.filter((t) => t.tagged).map((t) => t.userId), { ...push, title: `${by} tagged you on ${about}` }),
      pushTo(heard.filter((t) => !t.tagged).map((t) => t.userId), { ...push, title: `${by} on ${about}` }),
    ]),
  );
  await pingTeam({
    by,
    tagged: people.filter((p) => tagged.includes(p.id) && p.id !== user.id).map((p) => p.name),
    about,
    contactId: c.id,
  });
  return ok({ told: tell.length });
});

/** Take back your own message, or any message for a lead. A tag in it stops sharing the contact. */
export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const c = await openContact(user, ctx);
  const id = new URL(req.url).searchParams.get('comment') ?? '';
  const led = user.role === 'ADMIN' || user.leads.length > 0;
  const lead = led && !!(await prisma.contact.findFirst({ where: { AND: [{ id: c.id }, visibleTo({ ...user, id: '' })] }, select: { id: true } }));
  const res = await prisma.comment.deleteMany({ where: { id, contactId: c.id, ...(lead ? {} : { authorId: user.id }) } });
  if (!res.count) throw new HttpError(403, 'You can only delete your own messages');
  after(() => nudge('contact', c.id, user.id));
  return ok({ deleted: true });
});
