import { useSyncExternalStore } from 'react';
import { api } from './client-api';

/** Seconds you can still take an email back. Nothing has left the browser until then. */
const UNDO_MS = 5_000;

export interface Outgoing {
  id: string;
  who: string;
  text: string;
  /** Where it is posted, and with what. */
  url: string;
  body: unknown;
  /** What else the server needs to send it later by itself. */
  own: { type: 'new' } | { type: 'reply' | 'followup'; contact: string } | { type: 'mail'; thread: string };
  subject: string;
  /** The page to go back to if it fails. */
  page?: string;
  /** Brings the draft back when it is taken back or fails, for an email that has no page. */
  back?: () => void;
}
export interface Note {
  text: string;
  tone: 'plain' | 'red';
  undo?: () => void;
  href?: string;
  /** Something to do about it. Stays until closed, so there is time to read it. */
  offer?: { label: string; run: () => void };
}
interface State {
  sending: Record<string, Outgoing>;
  note: Note | null;
}

// Lives outside React on purpose: moving to another page must not lose an email that is about to go.
let state: State = { sending: {}, note: null };
const listeners = new Set<() => void>();
let hide: ReturnType<typeof setTimeout> | undefined;
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const EMPTY: State = { sending: {}, note: null };
export const useOutbox = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);

/** The one-line message in the corner. Problems stay until closed. */
export function say(text: string, more: Partial<Note> = {}) {
  clearTimeout(hide);
  set({ note: { text, tone: 'plain', ...more } });
  if (more.tone !== 'red' && !more.offer) hide = setTimeout(() => set({ note: null }), UNDO_MS);
}
export const hush = () => {
  clearTimeout(hide);
  set({ note: null });
};

export const SENT_EVENT = 'spark:sent';
const settle = (id: string) => {
  const sending = { ...state.sending };
  delete sending[id];
  set({ sending });
};
const warn = (e: BeforeUnloadEvent) => e.preventDefault();
const guard = () => (Object.keys(state.sending).length ? window.addEventListener('beforeunload', warn) : window.removeEventListener('beforeunload', warn));

/** Sends in a few seconds, unless it is taken back first. */
export function sendSoon(mail: Outgoing) {
  if (state.sending[mail.id]) return;
  saveDraft(mail.id, mail.text);
  set({ sending: { ...state.sending, [mail.id]: mail } });
  guard();
  const timer = setTimeout(async () => {
    // Past this point it can't be taken back, so the offer goes away.
    if (state.note?.undo === undo) say(`Sending to ${mail.who}…`);
    try {
      const { to } = await api<{ to: string }>(mail.url, { body: mail.body });
      dropDraft(mail.id);
      say(`Sent to ${to}.`);
    } catch (e) {
      say(`Not sent to ${mail.who}. ${(e as Error).message}`, { tone: 'red', href: mail.page });
      mail.back?.();
    }
    settle(mail.id);
    guard();
    window.dispatchEvent(new CustomEvent(SENT_EVENT, { detail: mail.id }));
  }, UNDO_MS);
  const undo = () => {
    clearTimeout(timer);
    settle(mail.id);
    guard();
    say('Not sent. Your draft is still there.');
    mail.back?.();
  };
  say(`Sending to ${mail.who}.`, { undo });
}

const KEY = 'spark.draft.';
/** Half-written replies, kept in this tab until sent. */
export const draftOf = (id: string): string => {
  try {
    return sessionStorage.getItem(KEY + id) ?? '';
  } catch {
    return '';
  }
};
export function saveDraft(id: string, text: string) {
  try {
    if (text.trim()) sessionStorage.setItem(KEY + id, text);
    else sessionStorage.removeItem(KEY + id);
  } catch {
    /* storage unavailable: drafts just aren't kept */
  }
}
/** An email with everything on it: its text, copies, files, and who it's to. */
export const dropDraft = (id: string) => ['', '.copies', '.files', '.head', '.forward'].forEach((k) => saveDraft(id + k, ''));
export function forgetDrafts() {
  try {
    Object.keys(sessionStorage).filter((k) => k.startsWith(KEY)).forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* nothing was kept */
  }
}
