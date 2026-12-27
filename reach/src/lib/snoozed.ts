import { useSyncExternalStore } from 'react';
import { api } from './client-api';
import { inTurn, tidy, untidy, type Held, type Send } from './mailbox';

/** What you snoozed, in the browser. The server brings them back, whether or not SPARK is open. */
export interface Nap {
  id: string;
  at: string;
}
interface State {
  list: Nap[] | null;
  quick: { label: string; at: string }[];
  error: string;
}
let state: State = { list: null, quick: [], error: '' };
const EMPTY = state;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
export const useSnoozed = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => state,
    () => EMPTY,
  );

/** Counts changes made here, so an answer that was already on its way can't undo one on screen. */
let edits = 0;
export const loadSnoozed = async () => {
  const before = edits;
  await api<{ snoozed: Nap[]; quick: State['quick'] }>('/api/mail/snoozed').then(
    (d) => set({ quick: d.quick, error: '', ...(before === edits ? { list: d.snoozed } : {}) }),
    (e: Error) => set({ error: e.message }),
  );
};
/** Times that went by while the window was open are no longer on offer. */
export const freshTimes = () => {
  set({ quick: state.quick.filter((q) => Date.parse(q.at) > Date.now()) });
  void loadSnoozed();
};

const put = (list: Nap[]) => {
  edits++;
  set({ list: list.sort((a, b) => a.at.localeCompare(b.at)) });
};
/** Takes them off the list here, and returns what they were set to. */
export function wakeUp(ids: readonly string[]): Nap[] {
  const had = (state.list ?? []).filter((n) => ids.includes(n.id));
  if (had.length) put(state.list!.filter((n) => !ids.includes(n.id)));
  return had;
}

const post = (ids: string[], at: string | null) => api<Awaited<ReturnType<Send>>>('/api/mail/snoozed', { body: { ids, at } });
/** For the ones that aren't in the inbox, so there is nothing to change on screen. */
const postAway = async (ids: string[], at: string | null) => {
  if (!ids.length) return;
  const { failed, why } = await inTurn(() => post(ids, at));
  if (failed.length) throw new Error(why ?? '');
};
const split = (held: readonly Held[]) => ({ inbox: held.filter((h) => h.place === 'inbox'), away: held.filter((h) => h.place !== 'inbox').map((h) => h.id) });

/** Out of the inbox until then. Returns how to undo it, and whether it worked. */
export function snooze(held: readonly Held[], at: string): { done: Promise<void>; undo: () => Promise<void> } {
  const { inbox, away } = split(held);
  const ids = held.map((h) => h.id);
  const had = wakeUp(ids).filter((n) => away.includes(n.id));
  put([...(state.list ?? []), ...ids.map((id) => ({ id, at }))]);
  const both = (work: Promise<unknown>[]) => Promise.all(work).then(() => {}).finally(loadSnoozed);
  return {
    done: both([tidy('archive', inbox, (some) => post(some, at)), postAway(away, at)]),
    undo: () => {
      wakeUp(ids);
      return both([untidy('archive', inbox), postAway(away.filter((id) => !had.some((n) => n.id === id)), null), snoozeAgain(had)]);
    },
  };
}
/** After an Undo: back to when each was coming back. */
export async function snoozeAgain(naps: readonly Nap[]): Promise<void> {
  const ahead = naps.filter((n) => Date.parse(n.at) > Date.now());
  if (!ahead.length) return;
  for (const n of ahead) await postAway([n.id], n.at);
  await loadSnoozed();
}

const OPEN = 'spark:snooze';
export interface Snoozing {
  items: readonly Held[];
  title: string;
  /** Once a time is picked. */
  picked?: () => void;
}
export const openSnooze = (what: Snoozing) => window.dispatchEvent(new CustomEvent(OPEN, { detail: what }));
export const onOpenSnooze = (run: (what: Snoozing) => void) => {
  const heard = (e: Event) => run((e as CustomEvent<Snoozing>).detail);
  window.addEventListener(OPEN, heard);
  return () => window.removeEventListener(OPEN, heard);
};
