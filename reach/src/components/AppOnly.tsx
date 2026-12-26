'use client';

import { signOut } from 'next-auth/react';
import { DownloadLink } from './AppSetup';
import { Scene, sceneButton, sceneLink } from './Scene';

/** For someone signed in on the website: their inbox is in the app. */
export function AppOnly({ who }: { who: string }) {
  return (
    <Scene title="Open the SPARK app">
      <p className="mb-6 mt-3 text-sm text-white/85">Your inbox is in the app on your Mac or Windows computer, not on the website.</p>
      <DownloadLink className={sceneButton} />
      <p className="mt-5 text-sm text-white/85">Signed in as {who}. <button type="button" className={sceneLink} onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button></p>
    </Scene>
  );
}
