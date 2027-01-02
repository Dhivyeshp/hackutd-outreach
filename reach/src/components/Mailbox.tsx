'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export interface MailItem {
  id: string;
  /** Starts a new labelled group whenever it differs from the row above. */
  group?: { id: string; label: string };
  title: string;
  sub: string;
  right?: string;
  /** Crossed out: this one is being left out. */
  off?: boolean;
}

/** Single-letter shortcuts, ignored while typing, in a dropdown or menu, in the new-email window, or with a dialog open. */
export function useKeys(keys: Record<string, (() => void) | undefined>) {
  const latest = useRef(keys);
  useEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || el.closest('input:not([type=checkbox]), textarea, select, dialog, [contenteditable], [role=menu], .compose')) return;
      // Enter on a focused link or button already does something.
      if (e.key === 'Enter' && el.closest('a, button')) return;
      const run = latest.current[e.key.toLowerCase()];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Emails down the left, the open one in the middle, who it is for on the right. */
export function Mailbox({ label, items, openId, onOpen, side, actions, children }: {
  label: string;
  items: MailItem[];
  openId: string;
  onOpen: (id: string) => void;
  side: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  const at = items.findIndex((i) => i.id === openId);
  const open = useRef<HTMLButtonElement>(null);
  // Braces matter: newer browsers return a promise here, and React would treat it as a cleanup.
  useEffect(() => {
    open.current?.scrollIntoView({ block: 'nearest' });
  }, [openId]);
  const step = (by: number) => items[at + by] && onOpen(items[at + by].id);
  useKeys({ j: () => step(1), k: () => step(-1), arrowdown: () => step(1), arrowup: () => step(-1) });

  return (
    <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[minmax(230px,340px)_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_270px]">
      <nav aria-label={label} className="max-h-[32dvh] shrink-0 overflow-y-auto bg-ink text-white md:max-h-none">
        {items.map((i, n) => (
          <div key={i.id}>
            {i.group && i.group.id !== items[n - 1]?.group?.id && <p className="px-5 pb-1.5 pt-4 text-xs text-white/60">{i.group.label}</p>}
            <button
              ref={i.id === openId ? open : undefined}
              type="button"
              aria-current={i.id === openId || undefined}
              onClick={() => onOpen(i.id)}
              className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-5 py-2 text-left text-sm ${i.id === openId ? 'bg-white/12 shadow-[inset_3px_0_var(--color-scarlet)]' : 'hover:bg-white/6'} ${i.off ? 'text-white/50 line-through' : ''}`}
            >
              <span className="truncate font-semibold">{i.title}</span>
              <span className="text-white/60">{i.right}</span>
              <span className="truncate text-white/60">{i.sub}</span>
            </button>
          </div>
        ))}
      </nav>
      <section aria-label="Email" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-12 md:py-8">
          <div className="max-w-2xl">{children}</div>
          <div className="mt-8 border-t border-line pt-5 xl:hidden">{side}</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-5 py-3 text-sm md:px-12">
          {actions}
          <KeyButton k="J" onClick={() => step(1)} disabled={at >= items.length - 1}>Next</KeyButton>
          <span className="ml-auto tabular-nums text-muted">{at + 1} of {items.length}</span>
        </div>
      </section>
      <aside aria-label="Details" className="hidden overflow-y-auto border-l border-line bg-wash px-6 py-8 xl:block">{side}</aside>
    </div>
  );
}

/** What the keys on this screen do. Hidden on phones, which have none. */
export function Keys({ items }: { items: [string, string][] }) {
  return (
    <span className="hidden gap-4 lg:flex">
      {items.map(([k, does]) => (
        <span key={k} className="flex items-center gap-1.5"><Key>{k}</Key>{does}</span>
      ))}
    </span>
  );
}
const Key = ({ children }: { children: ReactNode }) => <kbd className="rounded-[4px] bg-black/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium">{children}</kbd>;

export function KeyButton({ k, children, onClick, disabled }: { k: string; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="flex items-center gap-1.5 hover:underline disabled:opacity-40 disabled:no-underline">
      <kbd aria-hidden className="hidden rounded-[4px] bg-black/[0.06] px-1.5 py-0.5 font-sans text-[11px] font-medium md:inline">{k}</kbd>
      {children}
    </button>
  );
}

/** The email as it reads in an inbox: no box around it, HTML designs in a sandboxed frame. */
export function Letter({ subject, from, to, text, html, isHtmlTemplate, attachments = [] }: { subject: string; from?: string; to: string; text: string; html: string; isHtmlTemplate: boolean; attachments?: string[] }) {
  return (
    <>
      <h2 className="text-2xl font-medium leading-tight">{subject}</h2>
      <p className="mb-6 mt-1 text-sm text-muted">{from && `From ${from} `}{from ? 'to' : 'To'} {to}</p>
      {isHtmlTemplate ? (
        <iframe title="Email preview" sandbox="" srcDoc={html} className="h-[640px] w-full bg-white" />
      ) : (
        <div className="whitespace-pre-wrap text-[15px] leading-relaxed">{text}</div>
      )}
      {attachments.length > 0 && <p className="mt-4 text-sm text-muted">Attached: {attachments.join(', ')}</p>}
    </>
  );
}

/** Label and value pairs; empty ones are left out. */
export function Facts({ title, items }: { title: string; items: [string, ReactNode][] }) {
  return (
    <>
      <h3 className="font-display text-lg font-bold tracking-[-0.02em]">{title}</h3>
      <dl className="text-sm">
        {items.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="mt-3">
            <dt className="text-muted">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
