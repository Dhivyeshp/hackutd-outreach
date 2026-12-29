'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { downloadFor, useDevice } from '@/lib/device';
import { Scene, sceneButton, sceneLink } from './Scene';

const never = () => () => {};
const system = () => downloadFor(navigator.userAgent, navigator.maxTouchPoints)?.system ?? 'none';

const STEPS = {
  Mac: ['Open SPARK.dmg and drag SPARK into Applications.', "Open SPARK. Your Mac will say it can't check the app. Choose Done.", 'Go to System Settings, Privacy & Security, scroll down, and choose Open Anyway.'],
  Windows: ['Open SPARK-Setup.exe.', 'If Windows shows a warning, choose More info, then Run anyway.'],
};

/** For someone whose SPARK is an old version. A Mac can't replace an app that is running, and the Windows installer closes it by itself. */
const REPLACE = {
  Mac: ['Your browser downloads SPARK.dmg. Open it from there.', 'Quit SPARK with Cmd+Q, then drag the new one into Applications and choose Replace.', ...STEPS.Mac.slice(1)],
  Windows: ['Your browser downloads SPARK-Setup.exe. Open it from there.', ...STEPS.Windows.slice(1)],
};

/** Starts the download by itself, then says what to do with it. */
export function DownloadScreen() {
  const { installed } = useDevice();
  const os = useSyncExternalStore(never, system, () => '');
  if (os !== 'Mac' && os !== 'Windows') {
    return (
      <Scene title="Get SPARK">
        <div className={os ? '' : 'invisible'}>
          <p className="mt-3 text-sm text-white/85">SPARK is an app for Mac and Windows. Open this page on your computer to download it.</p>
          <p className="mt-6 text-sm"><Link href="/" className={sceneLink}>Back to the front page</Link></p>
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
      <ol className="mt-10 space-y-3 rounded-2xl bg-black/45 p-5 text-left text-sm leading-relaxed backdrop-blur-md">
        {(installed ? REPLACE : STEPS)[os].map((s, i) => (
          <li key={s} className="flex gap-3"><span aria-hidden className="grid size-5 shrink-0 place-items-center rounded-full bg-white/20 text-xs font-bold">{i + 1}</span>{s}</li>
        ))}
        <li className="pl-8 text-white/75">The warning shows once for each new version. It&apos;s there because the app isn&apos;t registered with {os === 'Mac' ? 'Apple' : 'Microsoft'}.</li>
      </ol>
      {installed && <p className="mt-6 text-sm"><Link href="/" className={sceneLink}>Back to SPARK</Link></p>}
    </Scene>
  );
}
