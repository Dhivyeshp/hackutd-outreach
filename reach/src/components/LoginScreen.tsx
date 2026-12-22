import { Brand } from './Brand';
import { SignInButton } from './SignInButton';
import { Notice } from './ui';

export function LoginScreen({ denied }: { denied: boolean }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-6 px-5">
      <div className="text-brand">
        <Brand />
      </div>
      <h1 className="text-2xl font-semibold leading-snug">Email sponsors and professors from your own acmutd.co inbox.</h1>
      {denied && <Notice tone="red">That account can&apos;t sign in. Use your @acmutd.co account, or ask an admin to invite you.</Notice>}
      <SignInButton />
      <p className="text-sm text-muted">Invited @acmutd.co accounts only.</p>
    </main>
  );
}
