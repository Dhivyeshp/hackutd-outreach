import type { MailChat, User } from '@prisma/client';
import { after } from 'next/server';
import { taggedIds, whoToTell } from './chat';
import { attach, fileInfo, inShort } from './chat-files';
import { prisma } from './db';
import { HttpError, ok } from './http';
import { liveFor, nudge } from './live';
import { pushTo } from './push';

/** Team chat about an email in someone's own Gmail. Private to them until they tag a teammate, who can then read that conversation. */

/** Anyone who can use SPARK. Someone not on a team yet couldn't open it. */
const REACHABLE = { disabled: false, OR: [{ role: 'ADMIN' as const }, { teams: { isEmpty: false } }, { leads: { isEmpty: false } }] };
const everyone = async () => (await prisma.user.findMany({ where: REACHABLE, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true } })).map((u) => ({ id: u.id, name: u.name || u.email }));

/** A chat this person may open: their own, or one they were tagged in. */
export async function sharedChat(user: { id: string }, id: string): Promise<MailChat & { owner: User }> {
  const chat = await prisma.mailChat.findFirst({ where: { id, OR: [{ ownerId: user.id }, { notices: { some: { userId: user.id, tagged: true } } }] }, include: { owner: true } });
  if (!chat) throw new HttpError(404, "This email doesn't exist, or it isn't shared with you");
  return chat;
}
export const ownChat = (user: { id: string }, threadId: string) => prisma.mailChat.findUnique({ where: { ownerId_threadId: { ownerId: user.id, threadId } } });

/** Reading marks the messages as read for this person. `chat` is null while nobody has written anything. */
export async function readChat(user: { id: string }, chat: MailChat | null) {
  const [people, comments] = await Promise.all([
    everyone(),
    chat ? prisma.mailComment.findMany({ where: { chatId: chat.id }, orderBy: { createdAt: 'desc' }, take: 200, include: { author: { select: { name: true, email: true } }, files: fileInfo } }) : [],
    chat && prisma.mailNotice.updateMany({ where: { chatId: chat.id, userId: user.id, readAt: null }, data: { readAt: new Date() } }),
  ]);
  return ok({ live: chat && liveFor('mail', chat.id), people, comments: comments.reverse().map((m) => ({ id: m.id, body: m.body, files: m.files, at: m.createdAt, by: m.author?.name || m.author?.email || 'Someone who left', mine: m.authorId === user.id })) });
}

export async function writeChat(user: { id: string; name: string; email: string }, chat: MailChat, { body, files }: { body: string; files: string[] }) {
  const [people, before, sharedWith] = await Promise.all([
    everyone(),
    prisma.mailComment.findMany({ where: { chatId: chat.id, authorId: { not: null } }, distinct: ['authorId'], select: { authorId: true } }),
    prisma.mailNotice.findMany({ where: { chatId: chat.id, tagged: true }, distinct: ['userId'], select: { userId: true } }),
  ]);
  const tagged = taggedIds(body, people);
  // Someone whose tag was taken back can't open it any more, so they don't hear about it either.
  const able = new Set([chat.ownerId, ...tagged, ...sharedWith.map((s) => s.userId)]);
  const active = new Set(people.map((p) => p.id));
  const tell = whoToTell({ authorId: user.id, tagged, pocId: chat.ownerId, talking: before.map((b) => b.authorId!) }).filter((t) => able.has(t.userId) && active.has(t.userId));
  const sent = await prisma.$transaction(async (tx) => {
    const m = await tx.mailComment.create({ data: { chatId: chat.id, authorId: user.id, body, notices: { create: tell.map((t) => ({ ...t, chatId: chat.id })) } } });
    await attach(tx, user.id, files, { mailCommentId: m.id });
    return tx.chatFile.findMany({ where: { mailCommentId: m.id }, ...fileInfo });
  });
  const by = user.name || user.email;
  const to = (t: (typeof tell)[number]) =>
    pushTo([t.userId], { title: t.tagged ? `${by} tagged you on ${chat.subject}` : `${by} on ${chat.subject}`, body: inShort(body, sent), url: t.userId === chat.ownerId ? `/mail/${chat.threadId}` : `/shared/${chat.id}`, tag: `mail-chat-${chat.id}` });
  after(() => Promise.all([nudge('mail', chat.id, user.id), ...tell.map(to)]));
  return ok({ told: tell.length });
}

/** Take back your own message, or any message on your own email. A tag in it stops sharing the email. */
export async function deleteFromChat(user: { id: string }, chat: MailChat | null, req: Request) {
  const id = new URL(req.url).searchParams.get('comment') ?? '';
  const res = chat && (await prisma.mailComment.deleteMany({ where: { id, chatId: chat.id, ...(chat.ownerId === user.id ? {} : { authorId: user.id }) } }));
  if (!chat || !res?.count) throw new HttpError(403, 'You can only delete your own messages');
  after(() => nudge('mail', chat.id, user.id));
  return ok({ deleted: true });
}

/** One line per email with messages this person hasn't read, newest first. */
export async function unreadMailChats(userId: string) {
  const unread = await prisma.mailNotice.findMany({
    where: { userId, readAt: null },
    orderBy: { comment: { createdAt: 'desc' } },
    take: 100,
    select: { tagged: true, chat: { select: { id: true, ownerId: true, threadId: true, subject: true } }, comment: { select: { files: fileInfo, body: true, createdAt: true, author: { select: { name: true, email: true } } } } },
  });
  return unread
    .filter((n, i) => unread.findIndex((x) => x.chat.id === n.chat.id) === i)
    .map((n) => ({
      id: n.chat.id,
      href: n.chat.ownerId === userId ? `/mail/${n.chat.threadId}` : `/shared/${n.chat.id}`,
      subject: n.chat.subject,
      tagged: unread.some((x) => x.chat.id === n.chat.id && x.tagged),
      by: n.comment.author?.name || n.comment.author?.email || 'Someone who left',
      body: inShort(n.comment.body, n.comment.files),
      at: n.comment.createdAt,
    }));
}
