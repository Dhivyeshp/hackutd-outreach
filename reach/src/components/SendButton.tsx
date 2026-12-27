'use client';

import { useEffect, useRef, useState } from 'react';
import { loadLater, useLater } from '@/lib/later';
import { forInput, sayWhen } from '@/lib/when';
import { Button, inputCls } from './ui';

/** The date and time field, with the hours emails can leave. */
export function TimeForm({ start, label, onPick, onCancel }: { start: string; label: string; onPick: (at: string) => void; onCancel: () => void }) {
  const [at, setAt] = useState(() => forInput(start));
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); onPick(new Date(at).toISOString()); }}>
      <div className="flex flex-wrap items-center gap-2">
        <input type="datetime-local" required autoFocus step={900} aria-label="When to send" className={`${inputCls} !w-auto`} value={at} onChange={(e) => setAt(e.target.value)} />
        <Button type="submit" disabled={!at}>{label}</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
      <p className="text-xs text-muted">Any day in the next 60, from 8am to 6:45pm.</p>
    </form>
  );
}

/** Send, with an arrow beside it to send later. */
export function SendButton({ children, disabled, onSend, onLater }: { children: string; disabled: boolean; onSend: () => void; onLater: (at: string) => void }) {
  const { quick } = useLater();
  const [open, setOpen] = useState<'' | 'menu' | 'time'>('');
  const root = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen('');
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const close = () => {
    setOpen('');
    arrow.current?.focus();
  };
  const pick = (at: string) => {
    setOpen('');
    onLater(at);
  };
  const row = 'flex w-full items-baseline justify-between gap-6 px-4 py-2 text-left hover:bg-wash focus-visible:bg-wash';
  return (
    <div
      ref={root}
      className="relative flex"
      onKeyDown={(e) => {
        if (!open) return;
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        } else if (open === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          const all = [...root.current!.querySelectorAll<HTMLElement>('[role=menuitem]')];
          all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : all.length - 1) + all.length) % all.length]?.focus();
        }
      }}
    >
      <Button className="!rounded-l-full !rounded-r-none !pl-6 !pr-4" disabled={disabled} onClick={onSend} title="⌘ or Ctrl + Enter">{children}</Button>
      <button
        ref={arrow}
        type="button"
        aria-label="Send later"
        title="Send later"
        aria-haspopup="menu"
        aria-expanded={!!open}
        disabled={disabled}
        onClick={() => {
          if (!open) void loadLater();
          setOpen(open ? '' : 'menu');
        }}
        className="ml-px grid h-9 w-9 place-items-center rounded-r-full bg-ink pr-1 text-white transition duration-150 hover:bg-[#3a3a3a] disabled:cursor-not-allowed disabled:opacity-45"
      >
        <svg aria-hidden viewBox="0 0 12 8" width={10} height={7} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-150 ${open ? '' : 'rotate-180'}`}><path d="M1 1.5 6 6.5l5-5" /></svg>
      </button>
      {open && (
        <div className="send-later absolute bottom-11 left-0 z-20 w-max max-w-[calc(100vw-3rem)] rounded-xl bg-white py-2 text-sm text-ink shadow-[0_4px_24px_rgb(0_0_0/0.22)] ring-1 ring-black/5">
          {open === 'menu' ? (
            <div role="menu" aria-label="Send later">
              {quick.map((q, i) => (
                <button key={q.at} type="button" role="menuitem" autoFocus={i === 0} className={row} onClick={() => pick(q.at)}>
                  <span>{q.label}</span><span className="text-muted">{sayWhen(q.at).replace(':00', '')}</span>
                </button>
              ))}
              <button type="button" role="menuitem" className={row} onClick={() => setOpen('time')}>Pick a date and time</button>
            </div>
          ) : (
            <div className="px-4 py-2"><TimeForm start={quick[0]?.at ?? new Date().toISOString()} label="Schedule" onPick={pick} onCancel={close} /></div>
          )}
        </div>
      )}
    </div>
  );
}
