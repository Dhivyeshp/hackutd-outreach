'use client';

import { signIn } from 'next-auth/react';
import { Button } from './ui';

export function SignInButton() {
  return (
    <Button className="h-11 w-full" onClick={() => signIn('google')}>
      Sign in with Google
    </Button>
  );
}

export function ConnectGmailButton() {
  return <Button onClick={() => signIn('gmail')}>Connect Gmail</Button>;
}
