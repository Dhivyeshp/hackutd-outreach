import type { Copies } from './copies';
import type { ChatFileInfo } from './file-types';
import { draftOf, saveDraft } from './outbox';

/** The email being forwarded, as the new-email window needs it. */
export interface Along { id: string; from: string; files: string[] }
interface NewDraft { text?: string; to?: string[]; subject?: string; forward?: Along; copies?: Copies; files?: ChatFileInfo[] }

/** Opens the new-email window. */
export const COMPOSE_EVENT = 'spark:compose';
const CURRENT = 'new.id';
/** The unfinished new email, or a fresh one. Kept in this window until it is sent. */
export function currentDraft(): string {
  const had = draftOf(CURRENT);
  if (had) return had;
  const id = crypto.randomUUID();
  saveDraft(CURRENT, id);
  return id;
}
export const setCurrent = (id: string) => saveDraft(CURRENT, id);

export const json = <T,>(key: string, none: T): T => {
  try {
    return JSON.parse(draftOf(key) || 'null') ?? none;
  } catch {
    return none;
  }
};

/** Throws when an email is half written: this one would take its place. */
export function assertFree(): void {
  const open = draftOf(CURRENT);
  if (open && ['', '.head', '.forward', '.files'].some((k) => draftOf(`new.${open}${k}`))) throw new Error("Send or discard the new email you're writing first, then try again.");
}

/** Puts an email's own parts back under its key. */
export function restore(key: string, d: NewDraft): void {
  saveDraft(key, d.text ?? '');
  saveDraft(`${key}.copies`, d.copies?.cc.length || d.copies?.bcc.length ? JSON.stringify(d.copies) : '');
  saveDraft(`${key}.files`, d.files?.length ? JSON.stringify(d.files) : '');
  saveDraft(`${key}.head`, d.to?.length || d.subject ? JSON.stringify({ to: d.to ?? [], subject: d.subject ?? '' }) : '');
  saveDraft(`${key}.forward`, d.forward ? JSON.stringify(d.forward) : '');
}

/** Starts a new email with something in it already. */
export function openDraft(d: NewDraft, id: string = crypto.randomUUID()): void {
  assertFree();
  restore(`new.${id}`, d);
  setCurrent(id);
  window.dispatchEvent(new Event(COMPOSE_EVENT));
}
