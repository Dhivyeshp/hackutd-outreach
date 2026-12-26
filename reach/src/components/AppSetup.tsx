'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { downloadFor, turnOff, turnOn, useDevice } from '@/lib/device';
import { say } from '@/lib/outbox';

const never = () => () => {};
const system = () => downloadFor(navigator.userAgent, navigator.maxTouchPoints)?.system ?? '';

/** Leads to the download page on a Mac or PC. Nothing on a phone, where there is no app. */
export function DownloadLink({ className = '' }: { className?: string }) {
  const os = useSyncExternalStore(never, system, () => '');
  return os ? <Link href="/download" className={className}>Download for {os}</Link> : null;
}

/** The same link, gone once this is the app. */
export function InstallButton({ className = '' }: { className?: string }) {
  const { installed } = useDevice();
  return installed ? null : <DownloadLink className={`inline-flex items-center ${className}`} />;
}

const enable = async () => {
  try {
    await turnOn();
  } catch (e) {
    say(`Notifications couldn't be turned on. ${(e as Error).message}`, { tone: 'red' });
  }
};

/** In the menu: turn this browser's notifications on or off. */
export function AlertsButton({ className = '' }: { className?: string }) {
  const { alerts } = useDevice();
  if (alerts === 'unknown' || alerts === 'unsupported') return null;
  if (alerts === 'blocked') return <p className={`${className} text-muted`}>Notifications are blocked. Allow them for this site in your browser&apos;s settings.</p>;
  return (
    <button type="button" role="switch" aria-checked={alerts === 'on'} className={`${className} flex items-center justify-between gap-3`} onClick={() => (alerts === 'on' ? void turnOff() : void enable())}>
      Notifications
      <span aria-hidden className={`flex h-[18px] w-8 rounded-full p-0.5 transition-colors ${alerts === 'on' ? 'bg-ink' : 'bg-zinc-300'}`}><span className={`size-3.5 rounded-full bg-white transition-transform ${alerts === 'on' ? 'translate-x-3.5' : ''}`} /></span>
    </button>
  );
}

const NO_THANKS = 'spark.alerts.later';
const asked = () => {
  try {
    return localStorage.getItem(NO_THANKS) === '1';
  } catch {
    return true;
  }
};

/** Asked once, above the inbox. Saying no keeps it in the menu. */
export function AlertsOffer() {
  const { alerts } = useDevice();
  const before = useSyncExternalStore(never, asked, () => true);
  const [gone, setGone] = useState(false);
  if (alerts !== 'off' || before || gone) return null;
  const close = () => {
    setGone(true);
    try {
      localStorage.setItem(NO_THANKS, '1');
    } catch {
      /* asked again next time */
    }
  };
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-4 py-2.5 text-sm md:px-6">
      <span className="mr-auto">Get a notification when someone replies or tags you, even with SPARK closed.</span>
      <button type="button" className="font-bold hover:underline" onClick={() => { close(); void enable(); }}>Turn on</button>
      <button type="button" className="text-muted hover:text-ink" onClick={close}>Not now</button>
    </div>
  );
}
