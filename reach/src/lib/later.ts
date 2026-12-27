import { useSyncExternalStore } from 'react';
import { api } from './client-api';
import type { ChatFileInfo } from './file-types';
import { assertFree, openDraft, restore, type Along } from './draft';
import { finish, hold, release, settled } from './autosave';
import { LEFT, saveDraft, say, SENT_EVENT, type Outgoing } from './outbox';
import { sayWhen } from './when';

/** One of your own emails that is set for later. */
export interface Later {
  id: string;
  /** Where its draft was kept: the contact, the conversation or the new email it belongs to. */
  draft: string;
  who: string;
  subject: string;
  text: string;
  files: number;
  at: string;
  sending: boolean;
  problem: string | null;
  /** They wrote again after this was written, so it can only be looked at once more, not sent as it is. */
  outdated: boolean;
  page: string | null;
}
export interface Quick { label: string; at: string }
interface State { list: Later[] | null; quick: Quick[]; error: string }

let state: State = { list: null, quick: [], error: '' };
const EMPTY = state;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};
export const useLater = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);

export const loadLater = () =>
  api<{ scheduled: Later[]; quick: Quick[] }>('/api/mail/scheduled').then(
    (d) => set({ list: d.scheduled, quick: d.quick, error: '' }),
    (e: Error) => set({ ...state, error: e.message }),
  );

/** The open conversation and the counters look again. */
const changed = async (draft: string) => {
  await loadLater();
  window.dispatchEvent(new CustomEvent(SENT_EVENT, { detail: draft }));
};
const post = <T,>(body: unknown) => api<T>('/api/mail/scheduled', { body });

const busy = new Set<string>();
/** Saves it on the server, which sends it at that time whether or not SPARK is open. False if it wasn't saved: the draft is still there. */
export async function sendAt(mail: Outgoing, at: string): Promise<boolean> {
  if (busy.has(mail.id)) return false;
  busy.add(mail.id);
  saveDraft(mail.id, mail.text);
  hold(mail.id);
  try {
    const draft = await settled(mail.id);
    const { draftLeft } = await post<{ draftLeft?: boolean }>({ action: 'schedule', at, who: mail.who, subject: mail.subject, mail: { ...(mail.body as object), ...mail.own }, draft });
    finish(mail.id);
    await changed(mail.id);
    const mine = state.list?.find((l) => l.draft === mail.id);
    if (draftLeft) say(`Set to go to ${mail.who} ${sayWhen(at)}. ${LEFT}`, { tone: 'red', href: '/?box=drafts' });
    else say(`Set to go to ${mail.who} ${sayWhen(at)}.`, mine ? { undo: () => void takeBack(mine) } : {});
    return true;
  } catch (e) {
    release(mail.id, e);
    say(`Not scheduled. ${(e as Error).message}`, { tone: 'red' });
    return false;
  } finally {
    busy.delete(mail.id);
  }
}

export async function move(l: Later, at: string): Promise<boolean> {
  return attempt(l, async () => {
    await post({ action: 'move', id: l.id, at });
    return `Set to go to ${l.who} ${sayWhen(at)}.`;
  });
}
export const sendNow = (l: Later) =>
  attempt(l, async () => {
    await post({ action: 'now', id: l.id });
    return `Sent to ${l.who}.`;
  });

/** Puts the draft back where it was written, with its files and copies. */
export const takeBack = (l: Later) =>
  attempt(l, async () => {
    const fresh = l.draft.startsWith('new.');
    if (fresh) assertFree();
    const { cc, bcc, ...d } = await post<{ text: string; cc: string[]; bcc: string[]; files: ChatFileInfo[]; to?: string[]; subject?: string; forward?: Along }>({ action: 'back', id: l.id });
    if (fresh) openDraft({ ...d, copies: { cc, bcc } }, l.draft.slice(4));
    else {
      restore(l.draft, { ...d, copies: { cc, bcc } });
      window.dispatchEvent(new CustomEvent(SENT_EVENT, { detail: l.draft }));
    }
    return "Taken back. It's a draft again.";
  });

async function attempt(l: Later, work: () => Promise<string>): Promise<boolean> {
  try {
    const said = await work();
    await changed(l.draft);
    say(said);
    return true;
  } catch (e) {
    say((e as Error).message, { tone: 'red' });
    void loadLater();
    return false;
  }
}
