import type { Kind } from './kind';

const key = (kind: Kind) => `spark.sheet.${kind}`;

/** The sheet last open on Contacts, remembered in this browser. Only call it in the browser. */
export function savedSheet(kind: Kind): string {
  try {
    return localStorage.getItem(key(kind)) ?? '';
  } catch {
    return '';
  }
}

export function keepSheet(kind: Kind, id: string): void {
  try {
    localStorage.setItem(key(kind), id);
  } catch {
    /* storage unavailable: it just won't be remembered */
  }
}
