import { useSyncExternalStore } from 'react';
import { api } from './client-api';
import type { Row } from './inbox';

/** What the browser remembers of the inbox, so going back to it is instant and only changed conversations are fetched. Gone on reload. */
export type MailRowData = Omit<Row, 'at'> & { at: string };
export interface Page {
  threads: { id: string; version: string }[];
  next: string | null;
  counts: { total: number; unread: number };
}
const rows = new Map<string, MailRowData>();
const pages = new Map<string, Page>();

export const cachedPage = (key: string) => pages.get(key);
/** `earlier` are the pages before this one: a conversation shows once, at its newest email. */
export const rowsOf = (page: Page, earlier: readonly (Page | undefined)[] = []) => {
  const shown = new Set(earlier.flatMap((p) => p?.threads.map((t) => t.id) ?? []));
  return page.threads.flatMap((t) => (shown.has(t.id) ? [] : (rows.get(t.id) ?? [])));
};
/** These conversations, whichever folder they are in. Ones no longer in Gmail are left out. */
export async function loadRows(ids: string[]): Promise<MailRowData[]> {
  for (let i = 0; i < ids.length; i += 30) (await api<{ rows: MailRowData[] }>('/api/mail/rows', { body: { ids: ids.slice(i, i + 30) } })).rows.forEach((r) => rows.set(r.id, r));
  return ids.flatMap((id) => rows.get(id) ?? []);
}
export const nextTo = (id: string, by: number): MailRowData | undefined => {
  const at = order.indexOf(id);
  return at < 0 ? undefined : rows.get(order[at + by] ?? '');
};
/** The list last looked at, which is what Next and Previous walk through. */
let order: string[] = [];
export const walk = (page: Page) => {
  order = page.threads.map((t) => t.id);
};

export async function loadPage(key: string): Promise<Page> {
  const page = await api<Page>(`/api/mail?${key}`);
  const stale = page.threads.filter((t) => rows.get(t.id)?.version !== t.version).map((t) => t.id);
  const version = new Map(page.threads.map((t) => [t.id, t.version]));
  // Kept under the version the list gave, so it is only fetched again when that changes.
  for (let i = 0; i < stale.length; i += 30) (await api<{ rows: MailRowData[] }>('/api/mail/rows', { body: { ids: stale.slice(i, i + 30) } })).rows.forEach((r) => rows.set(r.id, { ...r, version: version.get(r.id)! }));
  pages.set(key, page);
  setUnread(page.counts.unread);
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
export const checkUnread = () => api<Page['counts']>('/api/mail/counts').then((c) => setUnread(c.unread), () => {});
export const useUnread = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => unread,
    () => 0,
  );

/** 8:17 PM today, Dec 24 this year, 12/24/25 before that. */
export function mailTime(at: string | Date, now = new Date()): string {
  const d = new Date(at);
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.getFullYear() === now.getFullYear() ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' });
}
