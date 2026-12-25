'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import { install, installSteps, turnOff, turnOn, useDevice } from '@/lib/device';
import { say } from '@/lib/outbox';
import { Button } from './ui';

/** Installs SPARK, or explains how where the browser won't let a button do it. Gone once it runs in its own window. */
export function InstallButton({ className = '' }: { className?: string }) {
  const { installed } = useDevice();
  const how = useRef<HTMLDialogElement>(null);
  const [steps, setSteps] = useState('');
  if (installed) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={async () => {
          if (await install()) return;
          setSteps(installSteps(navigator.userAgent, navigator.maxTouchPoints));
          how.current?.showModal();
        }}
      >
        Install app
      </button>
      <dialog ref={how} aria-label="Install SPARK" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="palette m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl bg-white p-6 text-left text-ink shadow-2xl backdrop:bg-black/30">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static icon */}
        <img src="/icons/192.png" alt="" width={48} height={48} />
        <p className="mt-4 text-lg font-bold">Install SPARK</p>
        <p className="mt-2 text-sm leading-relaxed">{steps}</p>
        <p className="mt-2 text-sm leading-relaxed text-muted">It gets its own icon and window, and updates itself.</p>
        <Button className="mt-5" onClick={() => how.current?.close()}>Got it</Button>
      </dialog>
    </>
  );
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
const never = () => () => {};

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
