'use client';

import { signIn, signOut } from 'next-auth/react';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { Button, Notice, linkCls } from './ui';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#f2f2f0] px-5">
      <div className="rise w-full max-w-sm rounded-2xl bg-white p-8 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static icon */}
        <img src="/icons/192.png" alt="" width={56} height={56} className="mx-auto" />
        <h1 className="mt-5 text-xl font-bold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** Shown in the browser when the desktop app needs someone signed in. */
export function OpenApp({ challenge, who }: { challenge: string | null; who: string | null }) {
  const [state, setState] = useState<'ready' | 'busy' | 'sent'>('ready');
  const [error, setError] = useState('');
  if (!challenge) return <Card title="Start from the SPARK app"><p className="mt-3 text-sm text-muted">Open SPARK on your computer and choose Sign in with Google there.</p></Card>;
  const back = `/desktop/login?challenge=${challenge}`;
  if (!who) {
    return (
      <Card title="Sign in to SPARK">
        <p className="mb-6 mt-3 text-sm text-muted">Then you&apos;ll go back to the app.</p>
        <Button onClick={() => signIn('google', { callbackUrl: back })}>Sign in with Google</Button>
      </Card>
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
    <Card title={state === 'sent' ? 'Back to the app' : 'Continue in the SPARK app'}>
      <p className="mb-6 mt-3 text-sm text-muted">{state === 'sent' ? 'You can close this tab. If nothing opened, try again.' : `Signed in as ${who}`}</p>
      {error && <div className="mb-4 text-left"><Notice tone="red">{error}</Notice></div>}
      <Button disabled={state === 'busy'} onClick={open}>{state === 'sent' ? 'Try again' : 'Open SPARK'}</Button>
      <p className="mt-5 text-sm"><button type="button" className={linkCls} onClick={() => signOut({ callbackUrl: back })}>Use another account</button></p>
    </Card>
  );
}

/** Shown in the browser when someone in the desktop app chooses Connect Gmail. */
export function ConnectFromApp({ who, connected }: { who: string | null; connected: boolean }) {
  if (connected) return <Card title="Gmail is connected"><p className="mt-3 text-sm text-muted">Close this tab and go back to SPARK.</p></Card>;
  return (
    <Card title="Connect Gmail">
      <p className="mb-6 mt-3 text-sm text-muted">{who ? `For ${who}. Pick the same account on the next page.` : 'Pick the account you use in SPARK.'}</p>
      <Button onClick={() => signIn('gmail', { callbackUrl: '/desktop/gmail?done=1' })}>Continue with Google</Button>
    </Card>
  );
}
