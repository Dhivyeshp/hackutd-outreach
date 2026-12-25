'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { draftOf } from '@/lib/outbox';
import { useKeys } from './Mailbox';

export interface MailRow {
  id: string;
  who: string;
  what: ReactNode;
  when: string;
  /** Waiting on this person, so it stands out like an unread email. */
  unread?: boolean;
}
export interface RowAction {
  k: string;
  label: string;
  run: () => void;
}

/** The folders within a mailbox, along the top. Left and right arrows switch between them. */
export function MailTabs<T extends string>({ label, items, value, onChange, actions }: { label: string; items: { id: T; label: string; total?: number }[]; value: T; onChange: (id: T) => void; actions?: ReactNode }) {
  const at = items.findIndex((i) => i.id === value);
  const turn = (by: number) => onChange(items[(at + by + items.length) % items.length].id);
  useKeys({ arrowright: () => turn(1), arrowleft: () => turn(-1) });
  return (
    <div className="flex shrink-0 items-center gap-x-6 px-4 pb-3 pt-5 md:px-8">
      <div role="tablist" aria-label={label} className="flex min-w-0 flex-1 gap-6 overflow-x-auto">
        {items.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === value} onClick={() => onChange(s.id)} className={`whitespace-nowrap font-display text-xl tracking-[-0.03em] ${s.id === value ? 'font-bold' : 'text-[#767676] hover:text-ink'}`}>
            {s.label}
            {!!s.total && <span className={`ml-1.5 text-sm tabular-nums tracking-normal ${s.id === value ? 'text-scarlet' : ''}`}>{s.total}</span>}
          </button>
        ))}
      </div>
      {actions}
    </div>
  );
}

/** One line per email. J and K move, Enter opens, and the row you're on shows its shortcuts where the time was. */
export function MailRows({ rows, actionsFor }: { rows: MailRow[]; actionsFor?: (id: string) => RowAction[] }) {
  const router = useRouter();
  const [cursor, setCursor] = useState(0);
  const row = useRef<HTMLAnchorElement>(null);
  const at = Math.min(cursor, Math.max(rows.length - 1, 0));
  const current = rows[at];
  const actions = current ? (actionsFor?.(current.id) ?? []) : [];
  const move = (by: number) => {
    setCursor(Math.max(0, Math.min(rows.length - 1, at + by)));
    // Focus follows, so Enter opens this row even if a tab was clicked just before.
    requestAnimationFrame(() => row.current?.focus());
  };
  const go = current && (() => router.push(`/c/${current.id}`));
  useKeys({ j: () => move(1), arrowdown: () => move(1), k: () => move(-1), arrowup: () => move(-1), enter: go, o: go, ...Object.fromEntries(actions.map((a) => [a.k.toLowerCase(), a.run])) });

  return (
    <ul>
      {rows.map((r, i) => {
        const on = i === at;
        return (
          <li key={r.id} data-current={on || undefined} onMouseMove={() => !on && setCursor(i)} className={`flex items-center border-b border-[#efefef] ${on ? 'bg-blush shadow-[inset_3px_0_var(--color-scarlet)]' : ''}`}>
            <Link ref={on ? row : undefined} href={`/c/${r.id}`} className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 px-4 py-2.5 text-[15px] outline-none sm:grid-cols-[12rem_minmax(0,1fr)_auto] md:pl-8">
              <span className={`truncate ${r.unread ? 'font-bold' : ''}`}>{r.who}</span>
              <span className={`truncate max-sm:order-last max-sm:col-span-2 ${r.unread ? '' : 'text-muted'}`}>
                {draftOf(r.id) && <span className="mr-2 text-[#b80045]">Draft</span>}
                {r.what}
              </span>
              <span className={`text-sm tabular-nums text-muted md:pr-4 ${on && actions.length ? 'sm:hidden' : ''}`}>{r.when}</span>
            </Link>
            {on && actions.length > 0 && (
              <span className="hidden shrink-0 gap-4 pr-8 text-sm sm:flex">
                {actions.map((a) => (
                  <button key={a.k} type="button" onClick={a.run} className="font-medium hover:underline">
                    {a.label} <kbd aria-hidden className="ml-0.5 rounded-[3px] bg-white px-1.5 py-0.5 font-sans text-xs font-semibold">{a.k}</kbd>
                  </button>
                ))}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
