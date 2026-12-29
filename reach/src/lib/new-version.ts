import { useSyncExternalStore } from 'react';

/** Which release this page came from. Empty on a computer that isn't Vercel, where there is nothing to compare. */
export const BUILD = process.env.SPARK_BUILD ?? '';
/** The newest desktop app. The tests hold it to desktop/package.json. */
export const APP = '1.3.0';

const EVERY_MS = 10 * 60_000;
const HOUR_MS = 60 * 60_000;
const APP_QUIET = 'spark.appLater';

/** True when the installed app is older than the newest one. Every version puts "SPARK/1.2.0" in its user agent. A browser has none. */
export function oldApp(agent: string, newest = APP): boolean {
  const mine = /\bSPARK\/(\d+)\.(\d+)\.(\d+)/.exec(agent)?.slice(1).map(Number);
  if (!mine) return false;
  const want = newest.split('.').map(Number);
  const at = mine.findIndex((n, i) => n !== want[i]);
  return at >= 0 && mine[at] < want[at];
}

// Kept outside the page, so moving around SPARK neither asks again nor brings back what was put off.
let live = BUILD;
let checkedAt = Date.now();
let quietUntil = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Ask which release is live. It is a plain file, so this never wakes the database. */
export async function checkVersion(): Promise<void> {
  if (!BUILD || Date.now() - checkedAt < EVERY_MS) return;
  checkedAt = Date.now();
  try {
    const res = await fetch('/version', { cache: 'no-store' });
    const said = res.ok ? (await res.text()).trim() : '';
    // Anything else, such as a sign-in page from the Wi-Fi, says nothing about SPARK.
    if (!/^[\w-]{1,64}$/.test(said)) return;
    live = said;
    changed();
  } catch {
    // Offline. The next check will do.
  }
}

export type Update = 'site' | 'app' | null;
/** What to offer. Reloading comes first, because the new page may know of a newer app. */
export function updateNow(): Update {
  if (live !== BUILD && Date.now() >= quietUntil) return 'site';
  return oldApp(navigator.userAgent) && Date.now() >= Number(localStorage.getItem(APP_QUIET)) ? 'app' : null;
}

/** Not now. A reload is one click, so it asks again in an hour. A download takes longer, so that waits a day. */
export function later(what: Exclude<Update, null>): void {
  if (what === 'app') localStorage.setItem(APP_QUIET, String(Date.now() + 24 * HOUR_MS));
  else {
    quietUntil = Date.now() + HOUR_MS;
    setTimeout(changed, HOUR_MS);
  }
  changed();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useUpdate = () => useSyncExternalStore(subscribe, updateNow, () => null);
