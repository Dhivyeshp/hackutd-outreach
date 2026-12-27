import { useSyncExternalStore } from 'react';
import { api } from './client-api';
import type { GmailLabel } from './gmail-labels';
import type { Labelled } from './mailbox';

/** Your own Gmail labels, in the browser. SPARK's tags are the team's, and live in tags.ts. */
export type { GmailLabel };

let labels: GmailLabel[] | null = null;
const listeners = new Set<() => void>();
const set = (next: GmailLabel[]) => {
  // By name, so what is under a label comes right after it.
  labels = next.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  listeners.forEach((l) => l());
};
/** Null until the first load, and stays null when Gmail can't be reached. */
export const useMyLabels = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => labels,
    () => null,
  );

export const loadMyLabels = async () => set((await api<{ labels: GmailLabel[] }>('/api/mail/labels')).labels);
export async function newLabel(name: string): Promise<GmailLabel> {
  const made = await api<GmailLabel>('/api/mail/labels', { body: { name } });
  set([...(labels ?? []).filter((l) => l.id !== made.id), made]);
  return made;
}

export interface Shelf {
  label: GmailLabel;
  /** Its own part of the name, and how many labels it is under. */
  short: string;
  depth: number;
}
/** "School/Exams" goes under "School" when there is one. Without it the name stays whole. */
export function nested(all: readonly GmailLabel[]): Shelf[] {
  const names = new Set(all.map((l) => l.name));
  return all.map((label) => {
    const parts = label.name.split('/');
    const above = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
    const parent = above.findLast((n) => names.has(n));
    return { label, short: parent ? label.name.slice(parent.length + 1) : label.name, depth: above.filter((n) => names.has(n)).length };
  });
}

const OPEN = 'spark:labels';
export interface Labelling {
  items: readonly Labelled[];
  title: string;
  /** Told of every change, and of it going back if Gmail refuses. */
  show?: (id: string, how: (labels: string[]) => string[]) => void;
}
export const openLabels = (what: Labelling) => window.dispatchEvent(new CustomEvent(OPEN, { detail: what }));
export const onOpenLabels = (run: (what: Labelling) => void) => {
  const heard = (e: Event) => run((e as CustomEvent<Labelling>).detail);
  window.addEventListener(OPEN, heard);
  return () => window.removeEventListener(OPEN, heard);
};
