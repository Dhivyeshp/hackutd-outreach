'use client';

import { signOut } from 'next-auth/react';
import { forgetDrafts } from '@/lib/outbox';
import type { ShellUser } from '@/lib/shell-user';
import { Button } from './ui';

/** All that someone sees until an admin puts them on a team. */
export function NoTeam({ user }: { user: ShellUser }) {
  return (
    <main className="grid min-h-dvh place-items-center px-5">
      <div className="page-in max-w-sm text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
        <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={98} height={28} className="mx-auto mb-8" />
        <h1 className="text-xl font-bold">You&apos;re not on a team yet</h1>
        <p className="mt-3 text-sm text-muted">Ask a lead to put you on Marketing, Industry or Logistics, then reload this page.</p>
        <p className="mb-3 mt-8 text-sm text-muted">Signed in as {user.email}</p>
        <Button variant="secondary" onClick={() => { forgetDrafts(); void signOut({ callbackUrl: '/' }); }}>Sign out</Button>
      </div>
    </main>
  );
}
