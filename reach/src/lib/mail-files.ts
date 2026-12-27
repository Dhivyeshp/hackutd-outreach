import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from './db';
import { MAX_FILES, MAX_MAIL, sizeText } from './file-types';
import { HttpError } from './http';
import { campaignIdFor, type Kind } from './kind';
import type { MimeFile } from './mime';

/** Files that go out on emails. They are uploaded like chat files, but a reply's are deleted once Gmail has them. */
export const fileIds = z.array(z.string().max(40)).max(MAX_FILES, `Up to ${MAX_FILES} files on one email`);

/** Uploaded, and not on a chat message or a template. */
export const LOOSE = { commentId: null, mailCommentId: null, campaignId: null };
const gone = () => new HttpError(409, 'One of the files is gone. Attach it again', 'E_FILE_GONE');
const contents = { select: { name: true, type: true, data: true }, orderBy: { createdAt: 'asc' } } satisfies Prisma.ChatFileFindManyArgs;

export function assertFits(sizes: readonly { size: number }[]) {
  if (sizes.reduce((n, f) => n + f.size, 0) > MAX_MAIL) throw new HttpError(413, `Files on one email can be up to ${sizeText(MAX_MAIL)} together. Put bigger ones in Google Drive and paste the link`);
}

/** Whether these can still go out, without reading them. */
export async function assertPicked(userId: string, ids: readonly string[]): Promise<void> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return;
  const found = await prisma.chatFile.findMany({ where: { id: { in: wanted }, ownerId: userId, ...LOOSE }, select: { size: true } });
  if (found.length !== wanted.length) throw gone();
  assertFits(found);
}

/** Files on emails that are set for later, which the clean-up must leave alone. */
export const waitingFiles = async (): Promise<string[]> => (await prisma.scheduledMail.findMany({ where: { files: { isEmpty: false } }, select: { files: true } })).flatMap((m) => m.files);

/** Files someone just picked for a reply. All or none, and only their own. */
export async function pickedFiles(userId: string, ids: readonly string[]): Promise<MimeFile[]> {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return [];
  const where = { id: { in: wanted }, ownerId: userId, ...LOOSE };
  // Sizes first, so too much is never read into memory.
  const found = await prisma.chatFile.findMany({ where, select: { size: true } });
  if (found.length !== wanted.length) throw gone();
  assertFits(found);
  return prisma.chatFile.findMany({ where, ...contents });
}

/** The email is out and Gmail keeps its own copy. Anything left behind goes with the daily clean-up. */
export async function forgetFiles(userId: string, ids: readonly string[]): Promise<void> {
  if (ids.length) await prisma.chatFile.deleteMany({ where: { id: { in: [...ids] }, ownerId: userId, ...LOOSE } }).catch(() => {});
}

/** What goes on every first email of this kind. */
export const templateFiles = (kind: Kind): Promise<MimeFile[]> => prisma.chatFile.findMany({ where: { campaignId: campaignIdFor(kind) }, ...contents });
export const templateFileNames = async (kind: Kind): Promise<string[]> =>
  (await prisma.chatFile.findMany({ where: { campaignId: campaignIdFor(kind) }, orderBy: contents.orderBy, select: { name: true } })).map((f) => f.name);

/** Make these the template's files: the ones it already has, and new ones this person uploaded. */
export async function setTemplateFiles(tx: Prisma.TransactionClient, userId: string, campaignId: string, ids: readonly string[]): Promise<void> {
  const wanted = [...new Set(ids)];
  await tx.chatFile.deleteMany({ where: { campaignId, id: { notIn: wanted } } });
  await tx.chatFile.updateMany({ where: { id: { in: wanted }, ownerId: userId, ...LOOSE }, data: { campaignId } });
  const now = await tx.chatFile.findMany({ where: { campaignId }, select: { size: true } });
  if (now.length !== wanted.length) throw gone();
  assertFits(now);
}
