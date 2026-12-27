import { useEffect, useSyncExternalStore } from 'react';
import { api, ApiError } from './client-api';
import type { Copies } from './copies';
import type { ChatFileInfo } from './file-types';
import type { Opened } from './gmail-drafts';
import { draftOf, dropDraft, json, onDraft, restore, saveDraft, type Along } from './kept';

/** Keeps the emails being written in the writer's Gmail drafts as well, for whoever let SPARK change their Gmail. */

/** After they stop typing, and at least this often while they don't. */
const PAUSE_MS = 3_000;
const LONGEST_MS = 20_000;
const RETRY_MS = 20_000;

/** `changed` and `gone` mean the one in Gmail isn't ours any more, and wait for a choice. */
export type Saving = '' | 'saving' | 'saved' | 'failed' | 'changed' | 'gone';
interface Link {
  /** The last save Gmail has, as far as this window knows, and the ones it never heard back about. */
  base?: string;
  tried: string[];
  /** What that save looked like, to tell whether anything is new. */
  print: string;
  stop?: 'changed' | 'gone';
}
interface Live {
  open: number;
  /** On its way out: nothing is saved until that is decided. */
  held: boolean;
  state: Saving;
  since: number;
  timer?: ReturnType<typeof setTimeout>;
  /** What is being saved right now. */
  going?: string;
  run: Promise<void>;
}
const live = new Map<string, Live>();
const of = (key: string): Live => live.get(key) ?? live.set(key, { open: 0, held: false, state: '', since: 0, run: Promise.resolve() }).get(key)!;
/** Google said no after all. Not asked again until the page is loaded anew. */
let refused = false;
/** Saves that were sent, in case Gmail still shows the draft for a moment. */
const sent = new Set<string>();

const listeners = new Set<() => void>();
const show = (l: Live, state: Saving) => {
  l.state = state;
  listeners.forEach((run) => run());
};
export const DRAFTS_EVENT = 'spark:drafts';
/** The Drafts box looks again. */
export const draftsChanged = () => window.dispatchEvent(new Event(DRAFTS_EVENT));

const linkOf = (key: string): Link => ({ tried: [], print: '', ...json<Partial<Link>>(`${key}.gmail`, {}) });
const setLink = (key: string, link: Link) => saveDraft(`${key}.gmail`, JSON.stringify(link));

function contentOf(key: string) {
  const { cc, bcc } = { cc: [], bcc: [], ...json<Partial<Copies>>(`${key}.copies`, {}) };
  const head = json<{ to?: string[]; subject?: string }>(`${key}.head`, {});
  const files = json<ChatFileInfo[]>(`${key}.files`, []).map(({ id, name }) => ({ id, name }));
  return { to: head.to ?? [], cc, bcc, subject: head.subject ?? '', text: draftOf(key), files, forward: json<Along | undefined>(`${key}.forward`, undefined) };
}
const printOf = (key: string) => JSON.stringify(contentOf(key));
const isEmpty = (key: string) => {
  const { to, cc, bcc, subject, text, files, forward } = contentOf(key);
  return !(to.length || cc.length || bcc.length || files.length || subject || text || forward);
};
const isNew = (key: string) => {
  const link = linkOf(key);
  return printOf(key) !== link.print && (!!link.base || link.tried.length > 0 || !isEmpty(key));
};

async function save(key: string, { force = false, leaving = false } = {}): Promise<void> {
  const l = of(key);
  const link = linkOf(key);
  const print = printOf(key);
  if (refused || (!force && (l.held || link.stop)) || (leaving && l.going === print)) return;
  if (!force && !isNew(key)) return link.base ? show(l, 'saved') : undefined;
  clearTimeout(l.timer);
  l.since = 0;
  l.going = print;
  const name = crypto.randomUUID();
  // Noted first: a window that closes now never hears whether this arrived.
  setLink(key, { ...link, tried: [...link.tried, name].slice(-5) });
  show(l, 'saving');
  try {
    await api('/api/mail/drafts', { keepalive: leaving, body: { key, base: link.base, tried: link.tried, save: name, force, ...contentOf(key) } });
    setLink(key, { base: name, tried: [], print });
    show(l, 'saved');
    if (!link.base) draftsChanged();
    if (isNew(key)) touch(key);
  } catch (e) {
    stopped(key, e);
  } finally {
    l.going = undefined;
  }
}
/** What to do when Gmail didn't take it. */
function stopped(key: string, e: unknown) {
  const l = of(key);
  const code = e instanceof ApiError ? e.code : '';
  if (code === 'E_GMAIL_SCOPE' || code === 'E_GMAIL_NOT_CONNECTED') {
    // As for everyone who hasn't allowed it: the email stays in this tab, and nobody is bothered.
    refused = true;
    return show(l, '');
  }
  if (code === 'E_DRAFT_CHANGED' || code === 'E_DRAFT_GONE') {
    const stop = code === 'E_DRAFT_GONE' ? 'gone' : 'changed';
    setLink(key, stop === 'gone' ? { tried: [], print: '', stop } : { ...linkOf(key), stop });
    return show(l, stop);
  }
  show(l, 'failed');
  clearTimeout(l.timer);
  if (l.open) l.timer = setTimeout(() => void queue(key), RETRY_MS);
}
/** One save at a time, so an older one never lands on a newer one. */
const queue = (key: string, how?: { force?: boolean }) => {
  const l = of(key);
  return (l.run = l.run.then(() => save(key, how)));
};
function touch(key: string) {
  const l = of(key);
  if (refused || l.held || linkOf(key).stop || !isNew(key)) return;
  if (l.state === 'saved') show(l, '');
  l.since ||= Date.now();
  clearTimeout(l.timer);
  l.timer = setTimeout(() => void queue(key), Math.max(0, Math.min(PAUSE_MS, l.since + LONGEST_MS - Date.now())));
}

/** The email is on its way out, so its draft stays as it is until that is decided. */
export function hold(key: string) {
  const l = of(key);
  l.held = true;
  clearTimeout(l.timer);
}
/** Waits for a save that is already going, and says which one Gmail has. */
export async function settled(key: string): Promise<string | undefined> {
  await of(key).run;
  return linkOf(key).base;
}
/** It didn't go, so it is a draft like before. */
export function release(key: string, e?: unknown) {
  const l = of(key);
  l.held = false;
  if (e instanceof ApiError && e.code.startsWith('E_DRAFT_')) stopped(key, e);
  else if (l.open) touch(key);
}
/** It went, and the server deleted the draft in Gmail. */
export function finish(key: string) {
  const l = of(key);
  const { base } = linkOf(key);
  if (base) sent.add(base);
  dropDraft(key);
  l.held = false;
  show(l, '');
  if (base) draftsChanged();
}

/** Throws an unfinished email away, here and in Gmail. */
export async function throwAway(key: string): Promise<void> {
  hold(key);
  const base = await settled(key);
  finish(key);
  if (!base || refused) return;
  await api('/api/mail/drafts', { method: 'DELETE', keepalive: true, body: { key, base } });
  draftsChanged();
}
/** Its draft was just discarded from the list. One that is still open says so instead of going blank. */
export function forget(key: string, base: string) {
  if (linkOf(key).base !== base) return;
  if (!of(key).open && !isNew(key)) return finish(key);
  setLink(key, { tried: [], print: '', stop: 'gone' });
  show(of(key), 'gone');
}

/** Closed, with all of it in Gmail: it is in Drafts from now on, not in this tab. False when there was nothing to keep. */
export function putAway(key: string): boolean {
  const nothing = isEmpty(key);
  if (nothing) void throwAway(key).catch(() => {});
  else dropDraft(key);
  return !nothing;
}
/** Whether everything in it is in Gmail too, after one more try. */
export async function safe(key: string): Promise<boolean> {
  if (refused || of(key).held) return false;
  await queue(key);
  const link = linkOf(key);
  return !!link.base && !link.stop && link.print === printOf(key);
}

/** Goes on with a draft from Gmail. What is written here stays when it is newer, and nothing is chosen for them when both are. */
export function adopt(key: string, d: Opened, anyway = false) {
  const link = linkOf(key);
  if (sent.has(d.base)) return;
  if (!anyway && !isEmpty(key)) {
    if ([link.base, ...link.tried].includes(d.base)) return;
    if (printOf(key) !== link.print) {
      setLink(key, { ...link, stop: 'changed' });
      return show(of(key), 'changed');
    }
  }
  const mail = key.startsWith('mail.');
  restore(key, { text: d.text, copies: { cc: d.cc, bcc: d.bcc }, files: d.files, ...(mail ? {} : { to: d.to, subject: d.subject, forward: d.forward }) });
  setLink(key, { base: d.base, tried: [], print: printOf(key) });
  show(of(key), 'saved');
}
/** Ours over whatever is in Gmail, or as a new draft when that is gone. */
export function keepOurs(key: string) {
  setLink(key, { ...linkOf(key), stop: undefined });
  return queue(key, { force: true });
}

const flushAll = () => live.forEach((l, key) => l.open && void save(key, { leaving: true }));
const hidden = () => document.visibilityState === 'hidden' && flushAll();
let listening = false;

/** Keeps this email in Gmail while it is on screen. `left` hears whether all of it is safe there once it no longer is. */
export function useAutosave(key: string, on: boolean, left?: (key: string) => void): Saving {
  useEffect(() => {
    if (!on) return;
    if (!listening) {
      listening = true;
      window.addEventListener('pagehide', flushAll);
      document.addEventListener('visibilitychange', hidden);
    }
    const l = of(key);
    l.open++;
    const link = linkOf(key);
    show(l, link.stop ?? (link.base && link.print === printOf(key) ? 'saved' : ''));
    const stop = onDraft((id) => (id === key || id.startsWith(`${key}.`)) && !id.endsWith('.gmail') && touch(key));
    touch(key);
    return () => {
      stop();
      l.open--;
      if (l.held) return;
      void safe(key).then((ok) => ok && !l.open && !l.held && left?.(key));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `left` is only asked for at the end
  }, [key, on]);
  return useSyncExternalStore(
    (run) => {
      listeners.add(run);
      return () => void listeners.delete(run);
    },
    () => (on ? of(key).state : ''),
    () => '',
  );
}
