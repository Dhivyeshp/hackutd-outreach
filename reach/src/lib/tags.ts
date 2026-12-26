import { useSyncExternalStore } from 'react';
import { api } from './client-api';

/** The tags in the browser: which exist, and what they are on. Loaded apart from the mail, so a problem here never hides an email. */
export interface Tag {
  id: string;
  name: string;
  color: number;
  canEdit: boolean;
}
export type Target = { contactId: string } | { threadId: string };
interface Tags {
  labels: Tag[];
  contacts: Record<string, string[]>;
  threads: Record<string, string[]>;
}

let tags: Tags | null = null;
const listeners = new Set<() => void>();
const set = (next: Tags) => {
  tags = next;
  listeners.forEach((l) => l());
};

/** Counts changes made here, so an answer that was already on its way can't undo one on screen. */
let edits = 0;
export async function loadTags(): Promise<void> {
  const before = edits;
  const next = await api<Tags>('/api/tags');
  if (before === edits) set(next);
}
/** Null until the first load, and stays null if tags can't be reached. */
export const useTags = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => tags,
    () => null,
  );

const spot = (to: Target) => ('contactId' in to ? (['contacts', to.contactId] as const) : (['threads', to.threadId] as const));
export const tagsOn = (all: Tags | null, to: Target): Tag[] => {
  const [where, id] = spot(to);
  const ids = all?.[where][id];
  return ids ? all.labels.filter((l) => ids.includes(l.id)) : [];
};

const change = async (work: () => Promise<unknown>) => {
  edits++;
  try {
    await work();
  } finally {
    edits++;
    await loadTags().catch(() => {});
  }
};
/** Shows straight away, and goes back if the server says no. */
export function putTag(to: Target, labelId: string, on: boolean): Promise<void> {
  if (tags) {
    const [where, id] = spot(to);
    const rest = (tags[where][id] ?? []).filter((t) => t !== labelId);
    set({ ...tags, [where]: { ...tags[where], [id]: on ? [...rest, labelId] : rest } });
  }
  return change(() => api('/api/tags/on', { body: { labelId, to, on } }));
}
export const createTag = async (name: string): Promise<string> => {
  let id = '';
  await change(async () => {
    id = (await api<{ id: string }>('/api/tags', { body: { name } })).id;
  });
  return id;
};
export const editTag = (id: string, body: { name?: string; color?: number }) => change(() => api(`/api/tags/${id}`, { method: 'PATCH', body }));
export const deleteTag = (id: string) => change(() => api(`/api/tags/${id}`, { method: 'DELETE' }));

const OPEN = 'spark:tags';
export interface Tagging {
  to: Target;
  title: string;
}
export const openTags = (what: Tagging) => window.dispatchEvent(new CustomEvent(OPEN, { detail: what }));
export const onOpenTags = (run: (what: Tagging) => void) => {
  const heard = (e: Event) => run((e as CustomEvent<Tagging>).detail);
  window.addEventListener(OPEN, heard);
  return () => window.removeEventListener(OPEN, heard);
};
