import { Brand } from './Brand';
import { SignInButton } from './SignInButton';
import { Notice } from './ui';

export function LoginScreen({ denied }: { denied: boolean }) {
  return (
    <main className="grid min-h-screen md:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12 md:py-12">
        <Brand on="light" animate />
        <div className="my-auto w-full max-w-md space-y-6 py-12">
          <h1 className="rise text-4xl [animation-delay:0.15s] font-medium leading-[1.05] text-balance sm:text-5xl">Email sponsors and professors from your own inbox</h1>
          {denied && <Notice tone="red">That sign-in didn&apos;t work. Use the @acmutd.co account you were invited with. If you did, ask an admin to check your invite.</Notice>}
          <div className="rise [animation-delay:0.25s]"><SignInButton /></div>
          <p className="rise [animation-delay:0.32s] text-sm text-muted">Only invited @acmutd.co accounts can sign in.</p>
        </div>
      </div>
      <div aria-hidden className="hidden overflow-hidden bg-wash md:block">
        <div className="drift size-full bg-[url(/brand/gradient.webp)] bg-cover bg-bottom" />
      </div>
    </main>
  );
}
