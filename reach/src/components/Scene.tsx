import type { ReactNode } from 'react';

/** White on a dark photo-like background: the one main button on a Scene. */
export const sceneButton = 'press block w-full rounded-xl bg-[#f2f0ea] px-6 py-3.5 font-bold text-ink hover:bg-white disabled:opacity-60';
export const sceneLink = 'font-bold underline decoration-white/50 underline-offset-4 hover:decoration-white';

/** A full-screen night sky over mountains with one thing to do on it. For moments between the website and the app. */
export function Scene({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center overflow-hidden bg-[#141a33] px-5 py-16 text-center text-white">
      {/* eslint-disable-next-line @next/next/no-img-element -- one fixed size, already compressed */}
      <img src="/brand/night.webp" alt="" fetchPriority="high" className="absolute inset-0 -z-20 size-full object-cover" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_34rem_26rem_at_50%_52%,rgb(8_10_30/0.68),rgb(8_10_30/0.25)_70%,transparent)]" />
      <div className="rise w-full max-w-md">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static logo */}
        <img src="/brand/hackutd-on-dark.svg" alt="HackUTD" className="mx-auto h-9 w-auto" />
        <h1 aria-live="polite" className="mt-6 text-4xl font-semibold tracking-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}
