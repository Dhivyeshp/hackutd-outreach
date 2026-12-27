import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { SessionUser } from './auth';
import { prisma } from './db';
import { MAX_FILE, MAX_FILES, MAX_MAIL, cleanName, showable, typeOf, type ChatFileInfo } from './file-types';
import { HttpError } from './http';
import { LOOSE, waitingFiles } from './mail-files';
import { sharedChat } from './mail-chat';
import { openTo } from './roles';

/** All files together, so a pile of uploads can't run up the database bill. */
const MAX_TOTAL = 2_000_000_000;
const DAY_MS = 86_400_000;

export const messageBody = z
  .object({ body: z.string().trim().max(2_000).default(''), files: z.array(z.string().max(40)).max(MAX_FILES).default([]) })
  .refine((m) => m.body || m.files.length, 'Write something first');

/** Everything but the contents, which are only read when someone opens the file. */
export const fileInfo = { select: { id: true, name: true, type: true, size: true }, orderBy: { createdAt: 'asc' } } satisfies Prisma.ChatFileFindManyArgs;
/** What to say about a message in one line. */
export const inShort = (body: string, files: readonly { name: string }[]) => body || (files.length > 1 ? `sent ${files.length} files` : files.length ? `sent ${files[0].name}` : '');

async function contentsOf(req: Request): Promise<Uint8Array<ArrayBuffer>> {
  const tooBig = new HttpError(413, 'Files can be up to 4 MB. Put bigger ones in Google Drive and paste the link here');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_FILE) throw tooBig;
  const data = new Uint8Array(await req.arrayBuffer());
  if (!data.length) throw new HttpError(400, 'This file is empty');
  if (data.length > MAX_FILE) throw tooBig;
  return data;
}
async function assertRoom(size: number) {
  const { _sum } = await prisma.chatFile.aggregate({ _sum: { size: true } });
  if ((_sum.size ?? 0) + size > MAX_TOTAL) throw new HttpError(507, 'The space for files is full. Delete some old ones, or paste a Google Drive link');
}

/** The next piece of a file too big for one request. `at` is how much is already here, so a piece can't land twice or out of order. */
export async function growFile(user: SessionUser, id: string, at: number, req: Request): Promise<ChatFileInfo> {
  const data = await contentsOf(req);
  if (at + data.length > MAX_MAIL) throw new HttpError(413, 'Files on an email can be up to 15 MB. Put bigger ones in Google Drive and paste the link');
  await assertRoom(data.length);
  const grown = await prisma.$executeRaw`
    UPDATE "ChatFile" SET "data" = "data" || ${data}, "size" = "size" + ${data.length}
    WHERE "id" = ${id} AND "ownerId" = ${user.id} AND "size" = ${at} AND "commentId" IS NULL AND "mailCommentId" IS NULL AND "campaignId" IS NULL`;
  if (!grown) throw new HttpError(409, 'The upload got mixed up. Attach the file again');
  return prisma.chatFile.findUniqueOrThrow({ where: { id }, select: fileInfo.select });
}

export async function saveFile(user: SessionUser, given: string, req: Request): Promise<ChatFileInfo> {
  const name = cleanName(given);
  const type = typeOf(name);
  if (!type) throw new HttpError(415, "SPARK can't take this kind of file. Try a PDF, an Office document or a picture");
  const data = await contentsOf(req);
  // Picked but never posted or sent.
  await prisma.chatFile.deleteMany({ where: { ...LOOSE, id: { notIn: await waitingFiles() }, createdAt: { lt: new Date(Date.now() - DAY_MS) } } });
  await assertRoom(data.length);
  return prisma.chatFile.create({ data: { ownerId: user.id, name, type, size: data.length, data }, select: fileInfo.select });
}

/** Put files someone just uploaded on their message. All or none, and only their own. */
export async function attach(tx: Prisma.TransactionClient, userId: string, ids: readonly string[], to: { commentId: string } | { mailCommentId: string }): Promise<void> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return;
  const res = await tx.chatFile.updateMany({ where: { id: { in: wanted }, ownerId: userId, size: { lte: MAX_FILE }, ...LOOSE }, data: to });
  if (res.count !== wanted.length) throw new HttpError(409, 'One of the files is gone. Attach it again');
}

/** A file is open to exactly the people who can open the chat it is in. Before it is posted, only to whoever picked it. */
export async function openFile(user: SessionUser, id: string): Promise<Response> {
  const missing = new HttpError(404, "This file isn't here any more, or it isn't shared with you");
  const f = await prisma.chatFile.findUnique({ where: { id }, select: { ownerId: true, comment: { select: { contactId: true } }, mailComment: { select: { chatId: true } } } });
  if (!f) throw missing;
  if (f.comment) {
    if (!(await prisma.contact.findFirst({ where: { AND: [{ id: f.comment.contactId }, openTo(user)] }, select: { id: true } }))) throw missing;
  } else if (f.mailComment) await sharedChat(user, f.mailComment.chatId);
  else if (f.ownerId !== user.id) throw missing;
  const { name, type, data } = await prisma.chatFile.findUniqueOrThrow({ where: { id }, select: { name: true, type: true, data: true } });
  return new Response(new Uint8Array(data), {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `${showable(type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      // Not kept, so a deleted file or a taken back tag counts right away.
      'Cache-Control': 'private, no-store',
    },
  });
}
