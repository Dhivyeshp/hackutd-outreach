'use client';

import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Glyph } from './Glyph';

const round = 'grid size-9 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06] disabled:opacity-30 disabled:hover:bg-transparent';

/** For a page that isn't in the menu. Goes back to wherever they came from, or to `home` when it was opened directly. */
export function BackButton({ home, className = '' }: { home: string; className?: string }) {
  const router = useRouter();
  return <button type="button" aria-label="Back" title="Back" className={`${round} shrink-0 ${className}`} onClick={() => (window.history.length > 1 ? router.back() : router.push(home))}><Glyph name="back" /></button>;
}

/** Along the top of every open email: back, what can be done to it (a line of its own on a phone), whatever else applies, then previous and next. */
export function ThreadBar({ back, prev, next, tools, children }: { back: () => void; tools?: ReactNode; prev?: (() => void) | null; next?: (() => void) | null; children?: ReactNode }) {
  return (
    <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-1 border-b border-line px-3 text-sm">
      <button type="button" aria-label="Back" title="Back (Esc)" className={round} onClick={back}><Glyph name="back" /></button>
      {tools && <span className="max-sm:order-last max-sm:basis-full max-sm:pb-1 sm:ml-2">{tools}</span>}
      {children && <span className="ml-auto mr-3 flex gap-4">{children}</span>}
      {prev !== undefined && <button type="button" aria-label="Previous email" title="Previous (K)" className={round} disabled={!prev} onClick={() => prev?.()}><Glyph name="left" /></button>}
      {next !== undefined && <button type="button" aria-label="Next email" title="Next (J)" className={round} disabled={!next} onClick={() => next?.()}><Glyph name="right" /></button>}
    </div>
  );
}
