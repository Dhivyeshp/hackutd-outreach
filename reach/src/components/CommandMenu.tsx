'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { TEAM } from '@/lib/kind';
import { useKind } from './KindContext';

interface Command {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}
interface Found {
  id: string;
  company: string;
  uni: string;
  name: string;
  email: string;
}

const OPEN_EVENT = 'spark:search';
export const openSearch = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** ⌘K or Ctrl+K: jump to any page, team or contact without the mouse. */
export function CommandMenu({ pages }: { pages: { href: string; label: string; k?: string }[] }) {
  const { kind, setKind, user } = useKind();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const [active, setActive] = useState(0);
  const query = q.trim();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (dialog.current?.open) dialog.current.close();
      else if (!document.querySelector('dialog[open]')) dialog.current?.showModal();
    };
    const show = () => dialog.current?.open || dialog.current?.showModal();
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, []);
  useEffect(() => {
    if (query.length < 2) return;
    let stale = false;
    const t = setTimeout(() => {
      api<{ rows: Found[] }>(`/api/contacts?kind=${kind}&q=${encodeURIComponent(query)}`).then((d) => !stale && setFound(d.rows.slice(0, 8)), () => {});
    }, 150);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, kind]);

  const go = (href: string) => () => router.push(href);
  const commands: Command[] = [
    ...pages.map((p) => ({ id: p.href, label: `Go to ${p.label}`, hint: p.k && `G then ${p.k}`, run: go(p.href) })),
    ...user.teams.filter((k) => k !== kind).map((k) => ({ id: k, label: `Switch to ${TEAM[k].name}`, run: () => setKind(k) })),
  ].filter((c) => c.label.toLowerCase().includes(query.toLowerCase()));
  // Until the new search answers, keep only the old results that still fit.
  const people: Command[] = (query.length < 2 ? [] : found).map((c) => {
    const org = c.company || c.uni;
    return { id: c.id, label: org || c.name || c.email, hint: [org && c.name, c.email].filter(Boolean).join(', '), run: go(`/c/${c.id}`) };
  });
  const all = [...commands, ...people];
  const at = Math.min(active, Math.max(all.length - 1, 0));
  const choose = (c: Command | undefined) => {
    if (!c) return;
    dialog.current?.close();
    c.run();
  };

  return (
      <dialog
        ref={dialog}
        aria-label="Search and go to"
        onClose={() => { setQ(''); setFound([]); setActive(0); }}
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="palette mx-auto mt-[14dvh] w-[min(38rem,calc(100vw-2rem))] rounded-[10px] bg-white p-0 text-ink shadow-2xl backdrop:bg-black/30"
      >
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="commands"
          aria-activedescendant={all[at] && `command-${all[at].id}`}
          aria-label="Find a contact or page"
          placeholder="Find a contact, or go to a page"
          className="w-full border-b border-line px-5 py-4 text-base outline-none placeholder:text-[#767676]"
          value={q}
          onChange={(e) => { setQ(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (all.length) setActive((at + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(all[at]);
            }
          }}
        />
        <ul role="listbox" id="commands" aria-label="Results" className="max-h-[50dvh] overflow-y-auto py-2 text-sm">
          {all.map((c, i) => (
            <li key={c.id} id={`command-${c.id}`} role="option" aria-selected={i === at} onMouseMove={() => i !== at && setActive(i)} onClick={() => choose(c)} className={`flex cursor-pointer items-baseline gap-3 px-5 py-2 ${i === at ? 'bg-[#f3f3f5] shadow-[inset_2px_0_var(--color-scarlet)]' : ''}`}>
              <span className="shrink-0">{c.label}</span>
              {c.hint && <span className="truncate text-sm text-muted">{c.hint}</span>}
            </li>
          ))}
          {!all.length && <li className="px-5 py-2 text-muted">Nothing matches &quot;{query}&quot;.</li>}
        </ul>
      </dialog>
  );
}
