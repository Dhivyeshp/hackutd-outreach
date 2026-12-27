import { z } from 'zod';
import { prisma } from './db';
import { GmailError, type GmailClient } from './gmail';
import { HttpError } from './http-error';
import { getSetting, upsertSetting } from './settings';
import { DRAFT_PREFIX, draftSlot } from './mail-files';

/**
 * Which Gmail draft an email being written in SPARK is kept in. The email goes by the same key as in the browser:
 * `new.<id>` or `mail.<conversation>`.
 */
export interface Slot {
  /** Gmail's id of the draft, and of the email in it, which changes with every change. */
  id: string;
  version: string;
  /** Made up by the window that saved it last. A window that knows it has seen everything that is in there. */
  save: string;
  at: number;
  files: string[];
}
export const draftKey = z.string().regex(/^(new\.[\da-f-]{36}|mail\.\w{1,64})$/, 'not a draft');
export const saveId = z.string().regex(/^[\w-]{1,64}$/);

export const missing = (e: unknown) => e instanceof GmailError && /not found/i.test(e.message);
export const goneDraft = () => new HttpError(409, 'This draft was sent or deleted somewhere else. Check your Sent folder first', 'E_DRAFT_GONE');
export const changedDraft = () => new HttpError(409, 'This draft was changed somewhere else. Choose which one to keep', 'E_DRAFT_CHANGED');

export async function slotOf(userId: string, key: string): Promise<Slot | null> {
  const value = await getSetting(draftSlot(userId, key));
  return value ? (JSON.parse(value) as Slot) : null;
}
export const setSlot = (userId: string, key: string, slot: Slot) => upsertSetting(draftSlot(userId, key), JSON.stringify(slot));
export const freeSlot = (userId: string, key: string) => prisma.setting.deleteMany({ where: { key: draftSlot(userId, key) } });
/** The key this draft already has here. */
export async function keyOf(userId: string, draftId: string): Promise<string | null> {
  const prefix = `${DRAFT_PREFIX}${userId}:`;
  const row = await prisma.setting.findFirst({ where: { key: { startsWith: prefix }, value: { contains: `"id":${JSON.stringify(draftId)}` } } });
  return row && row.key.slice(prefix.length);
}

/**
 * Before an email goes out: is its draft still the one that window was looking at? Otherwise it may have been sent from a
 * phone already. `base` is the last save the window knows of. When Gmail can't say, sending goes ahead.
 */
export async function assertSameDraft(userId: string, gmail: Pick<GmailClient, 'getDraft'>, key: string, base: string | undefined): Promise<void> {
  if (!base) return;
  const slot = await slotOf(userId, key);
  if (!slot) throw goneDraft();
  if (slot.save !== base) throw changedDraft();
  const now = await gmail.getDraft(slot.id).catch((e: unknown) => {
    if (missing(e)) throw goneDraft();
    return null;
  });
  if (now && now.id !== slot.version) throw changedDraft();
}

/** The email is out, or set for later, so its draft goes. False when Gmail still has it. Never throws: the email itself is fine. */
export async function dropDraft(userId: string, gmail: Pick<GmailClient, 'deleteDraft'>, key: string): Promise<boolean> {
  try {
    const slot = await slotOf(userId, key);
    if (!slot) return true;
    const attempt = () => gmail.deleteDraft(slot.id).catch((e: unknown) => (missing(e) ? undefined : Promise.reject(e)));
    await attempt().catch(attempt);
    await freeSlot(userId, key);
    return true;
  } catch {
    return false;
  }
}
/** Added to what the browser is told, when the draft of a sent email is still in Gmail. */
export const leftOver = (dropped: boolean): { draftLeft?: boolean } => (dropped ? {} : { draftLeft: true });
