import type { Copies } from './copies';
import type { ChatFileInfo } from './file-types';

/** Unfinished emails, kept in this tab until they are sent. */

const KEY = 'spark.draft.';
const watchers = new Set<(id: string) => void>();
/** Hears about every change to an unfinished email. */
export const onDraft = (run: (id: string) => void) => {
  watchers.add(run);
  return () => void watchers.delete(run);
};
export const draftOf = (id: string): string => {
  try {
    return sessionStorage.getItem(KEY + id) ?? '';
  } catch {
    return '';
  }
};
export function saveDraft(id: string, text: string) {
  try {
    if (text.trim()) sessionStorage.setItem(KEY + id, text);
    else sessionStorage.removeItem(KEY + id);
  } catch {
    /* storage unavailable: drafts just aren't kept */
  }
  watchers.forEach((w) => w(id));
}
/** An email with everything on it: its text, copies, files, who it's to, and which Gmail draft it is in. */
export const dropDraft = (id: string) => ['', '.copies', '.files', '.head', '.forward', '.gmail'].forEach((k) => saveDraft(id + k, ''));
export function forgetDrafts() {
  try {
    Object.keys(sessionStorage).filter((k) => k.startsWith(KEY)).forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* nothing was kept */
  }
}
export const json = <T,>(key: string, none: T): T => {
  try {
    return JSON.parse(draftOf(key) || 'null') ?? none;
  } catch {
    return none;
  }
};

/** The email being forwarded, as the new-email window needs it. */
export interface Along { id: string; from: string; files: string[] }
export interface NewDraft { text?: string; to?: string[]; subject?: string; forward?: Along; copies?: Copies; files?: ChatFileInfo[] }
/** Puts an email's own parts back under its key. */
export function restore(key: string, d: NewDraft): void {
  saveDraft(key, d.text ?? '');
  saveDraft(`${key}.copies`, d.copies?.cc.length || d.copies?.bcc.length ? JSON.stringify(d.copies) : '');
  saveDraft(`${key}.files`, d.files?.length ? JSON.stringify(d.files) : '');
  saveDraft(`${key}.head`, d.to?.length || d.subject ? JSON.stringify({ to: d.to ?? [], subject: d.subject ?? '' }) : '');
  saveDraft(`${key}.forward`, d.forward ? JSON.stringify(d.forward) : '');
}
