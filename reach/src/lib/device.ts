import { useSyncExternalStore } from 'react';
import { api } from './client-api';

/** Chrome and Edge hand this over when the site can be installed. TypeScript doesn't know it yet. */
interface InstallEvent extends Event {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
/** Set by the desktop app (desktop/preload.js) and missing in a browser. */
interface DesktopApp {
  badge: (n: number) => void;
  alerts: (on?: boolean) => Promise<boolean>;
  onOpen: (open: (url: string) => void) => () => void;
}
declare global {
  interface Window {
    sparkDesktop?: DesktopApp;
  }
}
const desktop = () => (typeof window === 'undefined' ? undefined : window.sparkDesktop);
/** The app shows the notification itself, then asks the page to go where it points. */
export const onOpen = (open: (url: string) => void): (() => void) | undefined => desktop()?.onOpen(open);

const DOWNLOADS = 'https://github.com/Dhivyeshp/hackutd-outreach/releases/latest/download';
/** The desktop app for this computer, or null on a phone or anything else. */
export function downloadFor(agent: string, touch = 0): { system: 'Mac' | 'Windows'; href: string } | null {
  // An iPad says it is a Mac, but no Mac has a touchscreen.
  if (/Macintosh/.test(agent) && touch <= 1) return { system: 'Mac', href: `${DOWNLOADS}/SPARK.dmg` };
  if (/Windows NT/.test(agent)) return { system: 'Windows', href: `${DOWNLOADS}/SPARK-Setup.exe` };
  return null;
}

export type Alerts = 'unknown' | 'unsupported' | 'blocked' | 'off' | 'on';
interface State {
  /** Running in its own window already. */
  installed: boolean;
  offer: InstallEvent | null;
  alerts: Alerts;
}

const BEFORE: State = { installed: false, offer: null, alerts: 'unknown' };
let state = BEFORE;
const listeners = new Set<() => void>();
const set = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** What this browser can do and has turned on. */
export const useDevice = () => useSyncExternalStore(subscribe, () => state, () => BEFORE);

if (typeof window !== 'undefined') {
  const own = matchMedia('(display-mode: standalone)');
  state = { ...state, installed: own.matches || !!desktop() };
  own.addEventListener('change', () => set({ installed: own.matches || !!desktop() }));
  // Can fire before anything is on screen, so it is caught as soon as this file loads.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    set({ offer: e as InstallEvent });
  });
  window.addEventListener('appinstalled', () => set({ offer: null }));
}

/** True when the browser showed its own install window, false when the person has to do it from a menu. */
export async function install(): Promise<boolean> {
  const { offer } = state;
  if (!offer) return false;
  // Each offer works once. The browser sends another if they say no.
  set({ offer: null });
  await offer.prompt();
  return true;
}

/** How to install when the browser has no button for it. */
export function installSteps(agent: string, touch = 0): string {
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touch > 1)) return 'Tap Share, then Add to Home Screen.';
  if (/Edg\//.test(agent)) return 'Open the ••• menu at the top right, then Apps, then Install this site as an app.';
  if (/Android/.test(agent)) return 'Open the ⋮ menu, then Add to Home screen.';
  if (/Chrome\//.test(agent)) return 'Open the ⋮ menu at the top right, then Cast, save and share, then Install page as app. If it says Open in SPARK, you already have it.';
  if (/Macintosh/.test(agent) && /Safari\//.test(agent)) return 'In the menu bar at the top of the screen, choose File, then Add to Dock.';
  return "This browser can't install apps. Open SPARK in Chrome or Edge and try again.";
}

const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const register = async () => {
  await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  return navigator.serviceWorker.ready;
};
const tell = (sub: PushSubscription, hello = false) => {
  const { endpoint, keys } = sub.toJSON();
  return api('/api/push', { body: { endpoint, keys, hello } });
};

/** On opening the app: see where things stand, and make sure the server still has this browser under whoever is signed in. */
export async function checkAlerts(): Promise<void> {
  const app = desktop();
  if (app) return set({ alerts: (await app.alerts()) ? 'on' : 'off' });
  if (!able()) return set({ alerts: 'unsupported' });
  if (Notification.permission === 'denied') return set({ alerts: 'blocked' });
  try {
    const sub = Notification.permission === 'granted' ? await (await register()).pushManager.getSubscription() : null;
    if (sub) await tell(sub);
    set({ alerts: sub ? 'on' : 'off' });
  } catch {
    set({ alerts: 'off' });
  }
}

export async function turnOn(): Promise<void> {
  const app = desktop();
  if (app) return set({ alerts: (await app.alerts(true)) ? 'on' : 'off' });
  // Asked first: some browsers only allow the question straight after a click.
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return set({ alerts: answer === 'denied' ? 'blocked' : 'off' });
  const reg = await register();
  const { key } = await api<{ key: string }>('/api/push');
  // One left over from another copy of SPARK would be signed with the wrong key.
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch((e: unknown) => {
    // The browser couldn't sign up with its own notification service. Nothing SPARK sends can fix that.
    if (!(e instanceof DOMException) || e.name !== 'AbortError') throw e;
    throw new Error("Your browser couldn't reach its notification service. In Brave, turn on \"Use Google services for push messaging\" in Settings > Privacy and restart it. In other browsers, turn off any VPN or try another Wi-Fi.");
  });
  await tell(sub, true);
  set({ alerts: 'on' });
}

export async function turnOff(): Promise<void> {
  const app = desktop();
  if (app) return set({ alerts: (await app.alerts(false)) ? 'on' : 'off' });
  await forgetBrowser();
}

/** On signing out, so the next person at this computer doesn't get someone else's replies. The desktop app stops by itself. */
export async function forgetBrowser(): Promise<void> {
  if (!able()) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) {
    await api('/api/push', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  }
  set({ alerts: 'off' });
}

/** The number on the app's icon. */
export function badge(n: number): void {
  const app = desktop();
  if (app) return app.badge(n);
  if ('setAppBadge' in navigator) void (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
}
