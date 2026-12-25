'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { downloadFor } from '@/lib/device';
import { BrowserInstall } from './AppSetup';
import { Scene, sceneButton, sceneLink } from './Scene';

const never = () => () => {};
const system = () => downloadFor(navigator.userAgent, navigator.maxTouchPoints)?.system ?? 'none';

const STEPS = {
  Mac: ['Open SPARK.dmg and drag SPARK into Applications.', "Open SPARK. Your Mac will say it can't check the app. Choose Done.", 'Go to System Settings, Privacy & Security, scroll down, and choose Open Anyway.'],
  Windows: ['Open SPARK-Setup.exe.', 'If Windows shows a warning, choose More info, then Run anyway.'],
};

/** Starts the download by itself, then says what to do with it. */
export function DownloadScreen() {
  const os = useSyncExternalStore(never, system, () => '');
  if (os !== 'Mac' && os !== 'Windows') {
    return (
      <Scene title="Get SPARK">
        <div className={os ? 'mt-8' : 'invisible mt-8'}>
          <BrowserInstall className={sceneButton}>Install app</BrowserInstall>
          <p className="mt-5 text-sm">Or <Link href="/" className={sceneLink}>use SPARK in your browser</Link></p>
        </div>
      </Scene>
    );
  }
  const href = downloadFor(navigator.userAgent, navigator.maxTouchPoints)?.href;
  return (
    <Scene title="Downloading SPARK…">
      {/* In a frame, so this page stays put whatever the download does. */}
      <iframe src={href} title="Download" hidden />
      <a href={href} className={`${sceneButton} mt-8`}>Download SPARK for {os}</a>
      <p className="mt-4 text-sm">Or <Link href="/" className={sceneLink}>use SPARK in your browser</Link></p>
      <ol className="mt-10 space-y-3 rounded-2xl bg-black/45 p-5 text-left text-sm leading-relaxed backdrop-blur-md">
        {STEPS[os].map((s, i) => (
          <li key={s} className="flex gap-3"><span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-white/20 text-xs font-bold">{i + 1}</span>{s}</li>
        ))}
        <li className="pl-8 text-white/75">The warning only shows the first time. It&apos;s there because the app isn&apos;t registered with {os === 'Mac' ? 'Apple' : 'Microsoft'}.</li>
      </ol>
    </Scene>
  );
}
