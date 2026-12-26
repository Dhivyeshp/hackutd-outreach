'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { KIND_ADJ } from '@/lib/kind';
import { useKind } from './KindContext';
import { SendDialog } from './SendDialog';
import { Button, plural } from './ui';

interface Person {
  id: string;
  company: string;
  uni: string;
  name: string;
  email: string;
  status: string;
}
const nameOf = (p: Person) => p.company || p.uni || p.name || p.email;

/** The new-email window. Pick one person or fifty; the template is filled in for each and shown before anything goes. */
export function Compose({ team, onClose }: { team?: ReactNode; onClose: () => void }) {
  const { kind } = useKind();
  const [to, setTo] = useState<Person[]>([]);
  const [bulk, setBulk] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [count, setCount] = useState('50');
  const [hint, setHint] = useState('');
  const [checking, setChecking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ids = [...new Set([...to.map((p) => p.id), ...bulk])];
  const query = q.trim();

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (query.length < 2) return;
    let stale = false;
    const t = setTimeout(() => {
      api<{ rows: Person[] }>(`/api/contacts?kind=${kind}&q=${encodeURIComponent(query)}`).then((d) => !stale && setFound(d.rows), (e: Error) => !stale && setHint(e.message));
    }, 150);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, kind]);

  const options = query.length < 2 ? [] : found.filter((p) => p.status === 'PENDING' && !ids.includes(p.id)).slice(0, 6);
  const at = Math.min(active, Math.max(options.length - 1, 0));
  function add(p: Person) {
    setTo([...to, p]);
    setQ('');
    setActive(0);
    input.current?.focus();
  }
  async function addMany() {
    const n = Math.max(1, Math.min(500, Math.round(Number(count)) || 0));
    try {
      const r = await api<{ ids: string[]; available: number }>(`/api/contacts?kind=${kind}&pick=${n}`);
      setBulk(r.ids);
      setHint(r.ids.length ? '' : 'Everyone who can be emailed already has been.');
    } catch (e) {
      setHint((e as Error).message);
    }
  }

  if (checking) return <SendDialog ids={ids} onClose={onClose} onSent={() => {}} />;
  return (
    <section
      aria-label="New email"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ids.length) setChecking(true);
      }}
      className="rise fixed bottom-0 right-0 z-30 w-full rounded-t-[10px] border border-zinc-300 bg-white text-sm shadow-2xl sm:right-8 sm:w-[30rem]"
    >
      <div className="flex items-center justify-between rounded-t-[7px] px-5 pb-1 pt-4">
        <h2 className="text-[15px] font-bold">New email</h2>
        {team && <div className="ml-auto mr-4">{team}</div>}
        <button type="button" className="text-muted hover:text-ink" onClick={onClose}>Close</button>
      </div>
      <div className="relative border-b border-line px-5 py-3">
        <div className="flex max-h-32 flex-wrap items-center gap-1.5 overflow-y-auto">
          <label htmlFor="compose-to" className="mr-1 text-muted">To</label>
          {to.map((p) => (
            <span key={p.id} className="flex items-center gap-1.5 rounded-full bg-wash py-1 pl-3 pr-2">
              {nameOf(p)}
              <button type="button" aria-label={`Remove ${nameOf(p)}`} className="text-muted hover:text-ink" onClick={() => setTo(to.filter((x) => x.id !== p.id))}>×</button>
            </span>
          ))}
          {bulk.length > 0 && (
            <span className="flex items-center gap-1.5 rounded-full bg-wash py-1 pl-3 pr-2">
              {plural(bulk.length, 'contact')} not emailed yet
              <button type="button" aria-label="Remove them" className="text-muted hover:text-ink" onClick={() => setBulk([])}>×</button>
            </span>
          )}
          <input
            ref={input}
            id="compose-to"
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls="compose-people"
            aria-activedescendant={options[at] && `to-${options[at].id}`}
            autoComplete="off"
            className="min-w-32 flex-1 py-1 outline-none placeholder:text-[#767676]"
            placeholder={ids.length ? '' : 'Company, name or email'}
            value={q}
            onChange={(e) => { setQ(e.target.value); setActive(0); setHint(''); }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Backspace' && !q && to.length) setTo(to.slice(0, -1));
              if (!options.length || e.metaKey || e.ctrlKey) return;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((at + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
              } else if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                add(options[at]);
              }
            }}
          />
        </div>
        {options.length > 0 && (
          <ul role="listbox" id="compose-people" aria-label="Contacts" className="absolute inset-x-5 top-full z-10 border border-line bg-white py-1 shadow-lg">
            {options.map((p, i) => (
              <li key={p.id} id={`to-${p.id}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); add(p); }} className={`flex cursor-pointer gap-3 px-3 py-1.5 ${i === at ? 'bg-[#f3f3f5]' : 'hover:bg-wash'}`}>
                <span className="shrink-0">{nameOf(p)}</span>
                <span className="truncate text-muted">{p.email}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="min-h-44 space-y-4 px-5 py-4">
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void addMany(); }}>
          <label htmlFor="compose-count">Or add</label>
          <input id="compose-count" type="number" min={1} max={500} value={count} onChange={(e) => setCount(e.target.value)} className="h-8 w-16 rounded-[3px] border border-zinc-300 px-2" />
          <span>people nobody has emailed yet</span>
          <Button type="submit" variant="secondary" className="!h-8">Add</Button>
        </form>
        {query.length >= 2 && !options.length && found.length > 0 && <p className="text-muted">Anyone matching that has already been emailed. Find them with Search to write in their conversation.</p>}
        {hint && <p role="alert">{hint}</p>}
        <p className="text-muted">Each person gets the {KIND_ADJ[kind].toLowerCase()} template with their own details filled in, from their POC&apos;s inbox. You see it before anything goes out.</p>
      </div>
      <div className="flex items-center gap-4 px-5 pb-4">
        <Button disabled={!ids.length} onClick={() => setChecking(true)}>{ids.length > 1 ? `Preview ${ids.length} emails` : 'Preview email'}</Button>
      </div>
    </section>
  );
}
