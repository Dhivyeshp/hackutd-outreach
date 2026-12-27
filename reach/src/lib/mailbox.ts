import { useSyncExternalStore } from 'react';
import { api } from './client-api';
import type { Row } from './inbox';
import { applies, changeOf, moves, showsIn, wayBack, type Action, type MailState } from './mail-actions';

/** What the browser remembers of the inbox, so going back to it is instant and only changed conversations are fetched. Gone on reload. */
export type MailRowData = Omit<Row, 'at'> & {
  at: string;
  /** Where Gmail last said it was, once it has been moved from here. The list still has it, but may not show it. */
  from?: MailState['place'];
};
export interface Page {
  threads: { id: string; version: string }[];
  next: string | null;
  counts: { total: number; unread: number };
}
const rows = new Map<string, MailRowData>();
const pages = new Map<string, Page>();
/** Counts up on every change, so a list knows to draw itself again. */
let version = 0;
const watchers = new Set<() => void>();
const changed = () => {
  version++;
  watchers.forEach((w) => w());
};
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
export const useMailbox = () => useSyncExternalStore(watch, () => version, () => 0);

export const cachedPage = (key: string) => pages.get(key);
/** `earlier` are the pages before this one: a conversation shows once, at its newest email. */
export const rowsOf = (page: Page, earlier: readonly (Page | undefined)[] = []) => {
  const shown = new Set(earlier.flatMap((p) => p?.threads.map((t) => t.id) ?? []));
  return page.threads.flatMap((t) => (shown.has(t.id) ? [] : (rows.get(t.id) ?? [])));
};
/** These conversations, whichever folder they are in. Ones no longer in Gmail are left out. */
export async function loadRows(ids: string[]): Promise<MailRowData[]> {
  for (let i = 0; i < ids.length; i += 30) (await api<{ rows: MailRowData[] }>('/api/mail/rows', { body: { ids: ids.slice(i, i + 30) } })).rows.forEach(keep);
  return ids.flatMap((id) => rows.get(id) ?? []);
}
export const nextTo = (id: string, by: number): MailRowData | undefined => {
  const at = order.indexOf(id);
  return at < 0 ? undefined : rows.get(order[at + by] ?? '');
};
/** The list last looked at, which is what Next and Previous walk through. */
let order: string[] = [];
export const walk = (list: readonly { id: string }[]) => {
  order = list.map((t) => t.id);
};

export async function loadPage(key: string): Promise<Page> {
  const began = settled;
  const counting = sureCount();
  // Asked before Gmail had taken the last move, so it would bring back what just left. It is asked again after.
  const late = () => (moving || began !== settled ? pages.get(key) : undefined);
  const page = await api<Page>(`/api/mail?${key}`);
  const stale = page.threads.filter((t) => rows.get(t.id)?.version !== t.version).map((t) => t.id);
  const versions = new Map(page.threads.map((t) => [t.id, t.version]));
  const fresh: MailRowData[] = [];
  for (let i = 0; i < stale.length && !late(); i += 30) fresh.push(...(await api<{ rows: MailRowData[] }>('/api/mail/rows', { body: { ids: stale.slice(i, i + 30) } })).rows);
  const had = late();
  if (had) return had;
  // Kept under the version the list gave, so it is only fetched again when that changes.
  fresh.forEach((r) => keep({ ...r, version: versions.get(r.id)! }));
  if (!counting()) page.counts = { ...page.counts, unread };
  pages.set(key, page);
  setUnread(page.counts.unread);
  changed();
  return page;
}

let unread = 0;
const listeners = new Set<() => void>();
const setUnread = (n: number) => {
  if (n === unread) return;
  unread = n;
  listeners.forEach((l) => l());
};
/** The hint in the menu. A failed check leaves the last number up. */
export const checkUnread = () => {
  const counting = sureCount();
  return api<Page['counts']>('/api/mail/counts').then((c) => void (counting() && setUnread(c.unread)), () => {});
};
export const useUnread = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => unread,
    () => 0,
  );

/** Which conversations, and how they are before anything is done to them. */
export type Held = MailState & { id: string };
/** Sent to Gmail but not answered yet, so a refresh in the meantime doesn't undo it on screen. */
interface Op {
  ids: ReadonlySet<string>;
  on: (r: MailRowData) => MailRowData;
  /** Other lists may have it now. */
  moves: boolean;
}
const waiting: Op[] = [];
/** How many of those move something, and how many moves are over. */
let moving = 0;
let ended = 0;
/** Ask before counting, then after: false when something changed in between, so the count may be the old one. */
const sureCount = () => {
  const began = ended;
  return () => !waiting.length && began === ended;
};
let settled = 0;
export const useMoves = () => useSyncExternalStore(watch, () => settled, () => 0);

const change = (r: MailRowData, action: Action): MailRowData => ({ ...r, ...changeOf(action), ...(moves(action) ? { from: r.from ?? r.place } : {}) });
function keep(r: MailRowData) {
  const mine = waiting.filter((w) => w.ids.has(r.id));
  const from = mine.some((w) => w.moves) ? rows.get(r.id)?.from : undefined;
  rows.set(r.id, mine.reduce((row, w) => w.on(row), from ? { ...r, from } : r));
}
export const stillIn = (r: MailRowData, box: string, q: string) => !r.from || r.from === r.place || showsIn(r.place, box, q);

/** One conversation, if it was loaded before. */
export const rowFor = (id: string) => rows.get(id);

/** The lists each moved conversation was on, so Undo can put it back even after they were refreshed. */
const left = new Map<string, string[]>();
function putBack(r: MailRowData) {
  for (const key of left.get(r.id) ?? []) {
    const page = pages.get(key);
    if (!page || page.threads.some((t) => t.id === r.id)) continue;
    const at = page.threads.findIndex((t) => (rows.get(t.id)?.at ?? '') < r.at);
    pages.set(key, { ...page, threads: page.threads.toSpliced(at < 0 ? page.threads.length : at, 0, { id: r.id, version: r.version }) });
  }
}
function count(before: readonly MailState[], after: readonly MailState[]) {
  const inbox = (list: readonly MailState[]) => list.filter((s) => s.place === 'inbox');
  const total = inbox(after).length - inbox(before).length;
  const more = inbox(after).filter((s) => s.unread).length - inbox(before).filter((s) => s.unread).length;
  for (const [key, p] of pages) pages.set(key, { ...p, counts: { total: Math.max(0, p.counts.total + total), unread: Math.max(0, p.counts.unread + more) } });
  setUnread(Math.max(0, unread + more));
}
/** Gmail gets one change at a time, so an Undo can't overtake what it undoes. */
let queue: Promise<unknown> = Promise.resolve();
export function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const done = queue.then(work);
  queue = done.catch(() => {});
  return done;
}

export type Send = (ids: string[]) => Promise<{ failed: string[]; why: string | null }>;
/** Asks for a change that already shows on screen. Says which conversations Gmail wouldn't change, for the caller to put back. */
async function ask<T extends { id: string }>(op: Op, items: readonly T[], send: Send): Promise<{ failed: readonly T[]; problem: Error | null }> {
  waiting.push(op);
  if (op.moves) moving++;
  let failed = items;
  let problem: Error | null = null;
  try {
    const res = await inTurn(() => send([...op.ids]));
    failed = items.filter((i) => res.failed.includes(i.id));
    if (failed.length) problem = new Error(`${failed.length} of ${items.length} stayed as they were. ${res.why ?? ''}`.trim());
  } catch (e) {
    problem = e as Error;
  }
  waiting.splice(waiting.indexOf(op), 1);
  ended++;
  if (op.moves) {
    moving--;
    settled++;
  }
  return { failed, problem };
}

/**
 * Changes conversations on screen at once and then in Gmail. Whatever Gmail refuses goes back to how it was, and is what this
 * throws about. `send` is for when more has to happen than the action itself.
 */
export async function tidy(action: Action, held: readonly Held[], send: Send = (ids) => api('/api/mail/tidy', { body: { action, ids } })): Promise<void> {
  const items = held.filter((h) => applies(action, h));
  if (!items.length) return;
  const move = moves(action);
  for (const { id } of items) {
    const row = rows.get(id);
    if (!row) continue;
    if (move && !row.from) left.set(id, [...pages].filter(([, p]) => p.threads.some((t) => t.id === id)).map(([key]) => key));
    const next = change(row, action);
    rows.set(id, next);
    if (next.from === next.place) putBack(next);
  }
  count(items, items.map((i) => ({ ...i, ...changeOf(action) })));
  const asked = ask({ ids: new Set(items.map((i) => i.id)), on: (r) => change(r, action), moves: move }, items, send);
  changed();
  const { failed, problem } = await asked;
  for (const was of failed) {
    const row = rows.get(was.id);
    // Only what this changed: something else may have been done to it since.
    if (row) rows.set(was.id, { ...row, ...Object.fromEntries(Object.keys(changeOf(action)).map((k) => [k, was[k as keyof MailState]])) });
  }
  count(failed.map((i) => ({ ...i, ...changeOf(action) })), failed);
  changed();
  void checkUnread();
  if (problem) throw problem;
}

export interface Labelled {
  id: string;
  labels: string[];
}
type Relabel = (labels: string[]) => string[];
/** The same for labels. `show` is for whoever else shows them, such as an open conversation. */
export async function relabel(items: readonly Labelled[], { add = [], remove = [] }: { add?: string[]; remove?: string[] }, show: (id: string, how: Relabel) => void = () => {}): Promise<void> {
  const other = (l: string) => !add.includes(l) && !remove.includes(l);
  const put = (id: string, how: Relabel) => {
    const row = rows.get(id);
    if (row) rows.set(id, { ...row, labels: how(row.labels) });
    show(id, how);
  };
  const done: Relabel = (labels) => [...labels.filter(other), ...add];
  items.forEach((i) => put(i.id, done));
  // Taking a label off can take it off the list that is open.
  const asked = ask({ ids: new Set(items.map((i) => i.id)), on: (r) => ({ ...r, labels: done(r.labels) }), moves: true }, items, (ids) => api('/api/mail/labels/on', { body: { ids, add, remove } }));
  changed();
  const { failed, problem } = await asked;
  for (const was of failed) put(was.id, (labels) => [...labels.filter(other), ...was.labels.filter((l) => !other(l))]);
  changed();
  if (problem) throw problem;
}

/** Puts conversations that were just moved back where each one was. */
export async function untidy(action: Action, held: readonly Held[]): Promise<void> {
  const now = changeOf(action).place;
  if (!now) return;
  const places = [...new Set(held.map((h) => h.place))].filter((p) => p !== now);
  await Promise.all(places.map((p) => tidy(wayBack(now, p), held.filter((h) => h.place === p).map((h) => ({ ...h, place: now })))));
}

/** 8:17 PM today, Dec 24 this year, 12/24/25 before that. */
export function mailTime(at: string | Date, now = new Date()): string {
  const d = new Date(at);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.getFullYear() === now.getFullYear() ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' });
}
