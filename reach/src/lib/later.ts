import { useSyncExternalStore } from 'react';
import { api } from './client-api';
import type { ChatFileInfo } from './file-types';
import { draftOf, dropDraft, saveDraft, say, SENT_EVENT, type Outgoing } from './outbox';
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
  try {
    await post({ action: 'schedule', at, who: mail.who, subject: mail.subject, mail: { ...(mail.body as object), ...mail.own } });
    dropDraft(mail.id);
    await changed(mail.id);
    const mine = state.list?.find((l) => l.draft === mail.id);
    say(`Set to go to ${mail.who} ${sayWhen(at)}.`, mine ? { undo: () => void takeBack(mine) } : {});
    return true;
  } catch (e) {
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

/** Opens the new-email window. */
export const COMPOSE_EVENT = 'spark:compose';
/** Puts the draft back where it was written, with its files and copies. */
export const takeBack = (l: Later) =>
  attempt(l, async () => {
    const fresh = l.draft.startsWith('new.');
    const open = draftOf('new.id');
    if (fresh && open && (draftOf(`new.${open}`) || draftOf(`new.${open}.head`))) throw new Error("Send or discard the new email you're writing first, then take this one back.");
    const d = await post<{ text: string; cc: string[]; bcc: string[]; files: ChatFileInfo[]; to?: string; subject?: string }>({ action: 'back', id: l.id });
    saveDraft(l.draft, d.text);
    saveDraft(`${l.draft}.copies`, d.cc.length || d.bcc.length ? JSON.stringify({ cc: d.cc, bcc: d.bcc }) : '');
    saveDraft(`${l.draft}.files`, d.files.length ? JSON.stringify(d.files) : '');
    window.dispatchEvent(new CustomEvent(SENT_EVENT, { detail: l.draft }));
    if (fresh) {
      saveDraft(`${l.draft}.head`, JSON.stringify({ to: d.to, subject: d.subject }));
      saveDraft('new.id', l.draft.slice(4));
      window.dispatchEvent(new Event(COMPOSE_EVENT));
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
