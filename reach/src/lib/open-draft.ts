import { adopt, draftsChanged, forget, putAway, safe } from './autosave';
import { api } from './client-api';
import { assertFree, COMPOSE_EVENT, setCurrent } from './draft';
import type { Opened } from './gmail-drafts';
import { draftOf, say } from './outbox';

export const draftsIn = (thread: string) => api<{ drafts: Opened[] }>(`/api/mail/drafts?thread=${thread}`).then((d) => d.drafts);

/** Says which files are not on a draft any more, so nobody sends it without them by accident. */
export const sayLost = (d: Opened) => {
  if (d.lost.length) say(`${d.lost.join(', ')} ${d.lost.length > 1 ? "aren't" : "isn't"} in SPARK any more. Attach ${d.lost.length > 1 ? 'them' : 'it'} again before you send this.`, { tone: 'red' });
};

/** Goes on with a new email from Drafts, in the new-email window. False when that has to happen in Gmail. */
export async function continueDraft(d: Opened): Promise<boolean> {
  if (!d.key?.startsWith('new.')) return false;
  const current = `new.${draftOf('new.id')}`;
  // The one being written now can step aside once Gmail has all of it.
  if (current !== d.key && (await safe(current))) putAway(current);
  if (current !== d.key) assertFree();
  adopt(d.key, d);
  setCurrent(d.key.slice(4));
  window.dispatchEvent(new Event(COMPOSE_EVENT));
  sayLost(d);
  return true;
}
/** A click on a draft that isn't part of a conversation. `elsewhere` shows it to read. */
export async function openFromDrafts(thread: string, elsewhere: () => void): Promise<void> {
  try {
    const [d] = await draftsIn(thread);
    if (!d || !(await continueDraft(d))) elsewhere();
  } catch (e) {
    say((e as Error).message, { tone: 'red' });
  }
}

/** Asks first: Gmail keeps no copy of a discarded draft. */
export async function discardFrom(d: Opened): Promise<boolean> {
  if (!window.confirm(`Discard the draft${d.subject ? ` "${d.subject}"` : ''}? It can't be brought back.`)) return false;
  try {
    await api('/api/mail/drafts', { method: 'DELETE', body: { id: d.id, version: d.version } });
    if (d.key) forget(d.key, d.base);
    say('Draft discarded.');
    draftsChanged();
    return true;
  } catch (e) {
    say(`Not discarded. ${(e as Error).message}`, { tone: 'red' });
    return false;
  }
}
export async function discardNewest(thread: string): Promise<void> {
  try {
    const [d] = await draftsIn(thread);
    if (d) await discardFrom(d);
    else draftsChanged();
  } catch (e) {
    say(`Not discarded. ${(e as Error).message}`, { tone: 'red' });
  }
}
