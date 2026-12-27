import { useEffect, useSyncExternalStore } from 'react';
import { api } from './client-api';

let text: string | null = null;
let asking = false;
const listeners = new Set<() => void>();
const set = (next: string) => {
  text = next;
  listeners.forEach((l) => l());
};
/** Your signature. Asked for once, by the first page that writes an email. Null until it is known. */
export function useSignature(): string | null {
  useEffect(() => {
    if (text !== null || asking) return;
    asking = true;
    api<{ text: string }>('/api/me/signature').then((d) => set(d.text), () => {}).finally(() => (asking = false));
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => text,
    () => null,
  );
}
export const saveSignature = (next: string) => api<{ text: string }>('/api/me/signature', { body: { text: next } }).then((d) => set(d.text));

const EVENT = 'spark:signature';
export const editSignature = () => window.dispatchEvent(new Event(EVENT));
export const onEditSignature = (run: () => void) => {
  window.addEventListener(EVENT, run);
  return () => window.removeEventListener(EVENT, run);
};
