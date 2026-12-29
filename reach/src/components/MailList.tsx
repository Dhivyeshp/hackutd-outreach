'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { draftOf } from '@/lib/outbox';
import { STAGE_LABEL, type Stage } from '@/lib/stage';
import { openTags, useTags, type Tagging } from '@/lib/tags';
import { Glyph } from './Glyph';
import { useKeys } from './Mailbox';
import { StarButton, Tick, ToolButton, type Button } from './MailTools';
import { Chips } from './Tags';

export interface Contact {
  org: string;
  name: string;
  email: string;
  title?: string;
  stage: Stage;
  notes: string;
  poc?: string | null;
}

/** Who you're looking at, down the right side. */
export function ContactCard({ org, name, email, title, stage, notes, poc }: Contact) {
  const heading = name || org || email;
  return (
    <div className="text-[13px] leading-relaxed">
      <p className="text-[15px] font-bold">{heading}</p>
      {email && email !== heading && <p className="break-words text-muted">{email}</p>}
      {(title || (org && org !== heading)) && <p className="mt-3">{[title, org !== heading && org].filter(Boolean).join(', ')}</p>}
      <p className="mt-3">{STAGE_LABEL[stage]}</p>
      {poc && <p className="text-muted">POC {poc}</p>}
      {notes && <p className="mt-3 line-clamp-6 whitespace-pre-wrap break-words">{notes}</p>}
    </div>
  );
}

export interface MailRow {
  id: string;
  who: ReactNode;
  what: ReactNode;
  when: string;
  /** Where a click goes, when it isn't the contact with this id. */
  href?: string;
  /** What a half-written reply is kept under, when it isn't the id. */
  draftKey?: string;
  /** What a click does, when it isn't going to a page. */
  open?: () => void;
  /** Throws away the draft this row is about. */
  discard?: () => void;
  starred?: boolean;
  /** What its tags are kept on. Any list whose rows have this gets the chips and the L key. */
  tagging?: Tagging;
  /** Shown beside the list while this row is current. */
  about?: Contact;
  /** Waiting on this person, so it stands out like an unread email. */
  unread?: boolean;
  /** What can be done to it in Gmail, for lists of your own mail. Left out, the row has no tick box, star button or icons. */
  gmail?: {
    title: string;
    picked: boolean;
    pick: (range: boolean) => void;
    star: () => void;
    tools: (Button & { run: () => void })[];
    /** The keys go to the ticked rows, when there are any. */
    keys: Record<string, () => void>;
  };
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
    <div className="flex shrink-0 items-center gap-x-6 px-4 pb-4 pt-5 text-[15px] md:px-5">
      <div role="tablist" aria-label={label} className="flex min-w-0 flex-1 gap-6 overflow-x-auto">
        {items.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s.id === value} onClick={() => onChange(s.id)} className={`whitespace-nowrap ${s.id === value ? 'font-bold' : 'text-muted hover:text-ink'}`}>
            {s.label}
            {!!s.total && <span className={`ml-1.5 text-xs font-normal tabular-nums text-muted`}>{s.total}</span>}
          </button>
        ))}
      </div>
      {actions}
    </div>
  );
}

const hrefOf = (r: MailRow) => r.href ?? `/c/${r.id}`;

/** One line per email. J and K move, Enter opens, and the row you're on shows its shortcuts where the time was. */
export function MailRows({ rows, actionsFor }: { rows: MailRow[]; actionsFor?: (id: string) => RowAction[] }) {
  const router = useRouter();
  const canTag = !!useTags();
  const [cursor, setCursor] = useState(0);
  const row = useRef<HTMLAnchorElement>(null);
  const at = Math.min(cursor, Math.max(rows.length - 1, 0));
  const current = rows[at];
  const gmail = current?.gmail;
  const actions = current ? (actionsFor?.(current.id) ?? []) : [];
  const move = (by: number) => {
    setCursor(Math.max(0, Math.min(rows.length - 1, at + by)));
    // Focus follows, so Enter opens this row even if a tab was clicked just before.
    requestAnimationFrame(() => row.current?.focus());
  };
  const go = current && (current.open ?? (() => router.push(hrefOf(current))));
  useKeys({ j: () => move(1), arrowdown: () => move(1), k: () => move(-1), arrowup: () => move(-1), enter: go, o: go, l: canTag && current?.tagging ? (() => openTags(current.tagging!)) : undefined, ...gmail?.keys, ...Object.fromEntries(actions.map((a) => [a.k.toLowerCase(), a.run])) });

  return (
    <div className="flex items-start">
      <ul className="rows min-w-0 flex-1">
        {rows.map((r, i) => {
          const on = i === at;
          return (
            <li key={r.id} data-current={on || undefined} onMouseMove={() => !on && setCursor(i)} className={`relative flex items-center border-b border-black/[0.06] ${on ? `${r.gmail?.picked ? 'bg-[#ffdfe9]' : 'bg-[#fff0f5]'} shadow-[inset_2px_0_var(--color-scarlet)]` : r.gmail?.picked ? 'bg-[#ffe9f0]' : r.unread ? 'bg-white' : 'bg-[#f5f7fb]'}`}>
              {r.gmail && (
                <span className="flex shrink-0 pl-1.5 md:pl-2.5">
                  <Tick on={r.gmail.picked} label={`Select ${r.gmail.title}`} onClick={r.gmail.pick} />
                  <StarButton on={!!r.starred} what={r.gmail.title} onClick={r.gmail.star} className="size-8" />
                </span>
              )}
              <Link ref={on ? row : undefined} href={hrefOf(r)} onClick={r.open && ((e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); r.open!(); })} className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-2.5 text-sm outline-none sm:grid-cols-[12rem_minmax(0,1fr)_auto] ${r.gmail ? 'pl-1.5 pr-4' : 'px-4 md:pl-5'}`}>
                <span className={`truncate ${r.unread ? 'font-bold' : ''}`}>{r.starred && !r.gmail && <span role="img" aria-label="Starred" className="mr-1.5 inline-block align-[-3px] text-[#f4b400] [&_svg]:size-4"><Glyph name="star" solid /></span>}{r.who}</span>
                <span className={`truncate max-sm:order-last max-sm:col-span-2 ${r.unread ? '' : 'text-muted'}`}>
                  {draftOf(r.draftKey ?? r.id) && <span className="mr-2 text-[#b80045]">Draft</span>}
                  {r.tagging && <Chips to={r.tagging.to} />}
                  {r.what}
                </span>
                <span className={`text-xs tabular-nums ${r.unread ? 'font-bold text-ink' : 'text-muted'} md:pr-2 ${on && (actions.length || r.gmail?.tools.length) ? 'sm:hidden' : ''}`}>{r.when}</span>
              </Link>
              {on && r.gmail && r.gmail.tools.length > 0 && <span className={`flex shrink-0 max-sm:hidden ${canTag && r.tagging ? '' : 'mr-3'}`}>{r.gmail.tools.map((t) => <ToolButton key={t.label} tool={t} run={t.run} className="size-8" />)}</span>}
              {r.discard && <button type="button" aria-label="Discard this draft" title="Discard draft (#)" onClick={r.discard} className={`mr-1 grid size-8 shrink-0 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.07] hover:text-ink ${on ? '' : 'sm:hidden'}`}><Glyph name="trash" /></button>}
              {on && canTag && r.tagging && <button type="button" aria-label={`Tag ${r.tagging.title}`} title="Tag (L)" onClick={() => openTags(r.tagging!)} className={`mr-3 grid size-8 shrink-0 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.07] hover:text-ink max-sm:hidden ${actions.length ? 'order-last -ml-4' : ''}`}><Glyph name="tag" /></button>}
              {on && actions.length > 0 && (
                <span className="hidden shrink-0 gap-4 pr-6 text-xs sm:flex">
                  {actions.map((a) => (
                    <button key={a.k} type="button" onClick={a.run} className="font-medium hover:underline">
                      {a.label} <kbd aria-hidden className="ml-0.5 rounded-[3px] bg-white px-1.5 py-0.5 font-sans text-xs font-semibold ring-1 ring-black/10">{a.k}</kbd>
                    </button>
                  ))}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {current?.about && <aside aria-label="Contact" className="sticky top-0 hidden w-[300px] shrink-0 px-7 pb-6 pt-1 xl:block"><ContactCard {...current.about} /></aside>}
    </div>
  );
}
