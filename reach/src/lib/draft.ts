import { draftOf, restore, saveDraft, type NewDraft } from './kept';

export { json, restore, type Along } from './kept';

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

/** Throws when an email is half written: this one would take its place. */
export function assertFree(): void {
  const open = draftOf(CURRENT);
  if (open && ['', '.head', '.forward', '.files'].some((k) => draftOf(`new.${open}${k}`))) throw new Error("Send or discard the new email you're writing first, then try again.");
}

/** Starts a new email with something in it already. */
export function openDraft(d: NewDraft, id: string = crypto.randomUUID()): void {
  assertFree();
  restore(`new.${id}`, d);
  setCurrent(id);
  window.dispatchEvent(new Event(COMPOSE_EVENT));
}
