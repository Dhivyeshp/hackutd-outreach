import { useEffect, useSyncExternalStore } from 'react';
import { api } from './client-api';

/** `html` is there when it was copied from Gmail. */
export interface Signature { text: string; html: string }
let mine: Signature | null = null;
let asking = false;
const listeners = new Set<() => void>();
const set = (next: Signature) => {
  mine = next;
  listeners.forEach((l) => l());
};
/** Your signature. Asked for once, by the first page that writes an email. Null until it is known. */
export function useSignature(): Signature | null {
  useEffect(() => {
    if (mine !== null || asking) return;
    asking = true;
    api<Signature>('/api/me/signature').then(set, () => {}).finally(() => (asking = false));
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => mine,
    () => null,
  );
}
/** The one set up in Gmail, without keeping it yet. */
export const readGmailSignature = () => api<Signature>('/api/me/signature?from=gmail');
export const saveSignature = (next: { text: string } | { gmail: true }) => api<Signature>('/api/me/signature', { body: next }).then(set);

const EVENT = 'spark:signature';
export const editSignature = () => window.dispatchEvent(new Event(EVENT));
export const onEditSignature = (run: () => void) => {
  window.addEventListener(EVENT, run);
  return () => window.removeEventListener(EVENT, run);
};
