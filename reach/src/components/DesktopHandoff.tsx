'use client';

import { signIn, signOut } from 'next-auth/react';
import { useState } from 'react';
import { api } from '@/lib/client-api';
import { Scene, sceneButton, sceneLink } from './Scene';
import { Notice } from './ui';

/** Shown in the browser when the desktop app needs someone signed in. */
export function OpenApp({ challenge, who }: { challenge: string | null; who: string | null }) {
  const [state, setState] = useState<'ready' | 'busy' | 'sent'>('ready');
  const [error, setError] = useState('');
  if (!challenge) return <Scene title="Start from the SPARK app"><p className="mt-3 text-sm text-white/85">Open SPARK on your computer and choose Sign in with Google there.</p></Scene>;
  const back = `/desktop/login?challenge=${challenge}`;
  if (!who) {
    return (
      <Scene title="Sign in to SPARK">
        <p className="mb-6 mt-3 text-sm text-white/85">Then you&apos;ll go back to the app.</p>
        <button type="button" className={sceneButton} onClick={() => signIn('google', { callbackUrl: back })}>Sign in with Google</button>
      </Scene>
    );
  }
  const open = async () => {
    setState('busy');
    setError('');
    try {
      const { link } = await api<{ link: string }>('/api/desktop/code', { body: { challenge } });
      window.location.href = link;
      setState('sent');
    } catch (e) {
      setError((e as Error).message);
      setState('ready');
    }
  };
  return (
    <Scene title={state === 'sent' ? 'Opening SPARK…' : 'Continue in the app'}>
      <p className="mb-6 mt-3 text-sm text-white/85">{state === 'sent' ? 'You can close this tab. If nothing opened, try again.' : `Signed in as ${who}`}</p>
      {error && <div className="mb-4 text-left"><Notice tone="red">{error}</Notice></div>}
      <button type="button" className={sceneButton} disabled={state === 'busy'} onClick={open}>{state === 'sent' ? 'Try again' : 'Open SPARK'}</button>
      <p className="mt-5 text-sm"><button type="button" className={sceneLink} onClick={() => signOut({ callbackUrl: back })}>Use another account</button></p>
    </Scene>
  );
}

/** Shown in the browser when someone in the desktop app chooses Connect Gmail. */
export function ConnectFromApp({ who, connected }: { who: string | null; connected: boolean }) {
  if (connected) return <Scene title="Gmail is connected"><p className="mt-3 text-sm text-white/85">Close this tab and go back to SPARK.</p></Scene>;
  return (
    <Scene title="Connect Gmail">
      <p className="mb-6 mt-3 text-sm text-white/85">{who ? `For ${who}. Pick the same account on the next page.` : 'Pick the account you use in SPARK.'}</p>
      <button type="button" className={sceneButton} onClick={() => signIn('gmail', { callbackUrl: '/desktop/gmail?done=1' })}>Continue with Google</button>
    </Scene>
  );
}
