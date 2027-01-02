'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { isAuto, KIND_ADJ } from '@/lib/kind';
import { useKind } from './KindContext';
import { SendDialog } from './SendDialog';
import { TemplatePreview } from './TemplatePreview';
import { Button, plural, Tabs } from './ui';
import { Write } from './Write';

interface Person {
  id: string;
  company: string;
  uni: string;
  name: string;
  email: string;
  status: string;
}
const nameOf = (p: Person) => p.company || p.uni || p.name || p.email;

/** The new-email window: your own words to anyone, or the team's template to people on the list. */
export function Compose({ team, reopen, onClose: gone }: { team?: ReactNode; reopen: () => void; onClose: () => void }) {
  const { kind, user } = useKind();
  // Vendors are written to from their own page, so there is no template to send from here.
  const templates = user.teams.some(isAuto);
  const [how, setHow] = useState<'own' | 'template'>('own');
  const [ids, setIds] = useState<string[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** Looking at the template for a moment isn't closing it. */
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => void (closed.current = true);
  }, []);
  // Slides away first, then really closes.
  const onClose = () => {
    if (leaving) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return gone();
    setLeaving(true);
    setTimeout(gone, 200);
  };
  if (ids) return <SendDialog ids={ids} onClose={gone} onSent={() => {}} />;
  return (
    <section
      aria-label="New email"
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      className={`compose fixed bottom-0 right-0 z-30 flex max-h-[calc(100dvh-1rem)] w-full flex-col rounded-t-xl border border-zinc-300 bg-white text-sm shadow-2xl sm:right-8 sm:w-[min(44rem,calc(100vw-4rem))] ${leaving ? 'leaving' : ''}`}
    >
      <div className="flex items-center justify-between rounded-t-[7px] px-5 pb-1 pt-4">
        <h2 className="text-[15px] font-bold">New email</h2>
        {team && how === 'template' && <div className="ml-auto mr-4">{team}</div>}
        <button type="button" className="text-muted hover:text-ink" onClick={onClose}>Close</button>
      </div>
      <div className="px-5" hidden={!templates}>
        <Tabs label="What to send" value={how} onChange={setHow} items={[{ value: 'own', label: 'Write my own' }, { value: 'template', label: 'Use the template' }]} />
      </div>
      {how === 'own' ? <Write reopen={reopen} onClose={onClose} closed={closed} /> : isAuto(kind) ? <FromTemplate key={kind} preview={setIds} /> : <p className="px-5 pb-8 pt-4">Vendors are written to one at a time. Open one on Contacts and press Write the first email.</p>}
    </section>
  );
}

/** Pick one person or fifty; the template is filled in for each and shown before anything goes. */
function FromTemplate({ preview }: { preview: (ids: string[]) => void }) {
  const { kind, user } = useKind();
  const lead = user.leads.includes(kind);
  const [to, setTo] = useState<Person[]>([]);
  const [bulk, setBulk] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [active, setActive] = useState(0);
  const [count, setCount] = useState('50');
  const [hint, setHint] = useState('');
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

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ids.length) preview(ids); }}>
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
      <div className="min-h-44 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {lead && <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void addMany(); }}>
          <label htmlFor="compose-count">Or add</label>
          <input id="compose-count" type="number" min={1} max={500} value={count} onChange={(e) => setCount(e.target.value)} className="h-8 w-16 rounded-[3px] border border-zinc-300 px-2" />
          <span>people nobody has emailed yet</span>
          <Button type="submit" variant="secondary" className="!h-8">Add</Button>
        </form>}
        {query.length >= 2 && !options.length && found.length > 0 && <p className="text-muted">Anyone matching that has already been emailed. Find them with Search to write in their conversation.</p>}
        {hint && <p role="alert">{hint}</p>}
        <p className="text-muted">Each person gets the {KIND_ADJ[kind].toLowerCase()} template with their own details filled in, from their POC&apos;s inbox. Nothing goes out until you confirm on the next screen.</p>
        <TemplatePreview ids={ids} />
      </div>
      <div className="flex items-center gap-4 border-t border-line px-5 py-3">
        <Button disabled={!ids.length} onClick={() => preview(ids)}>{ids.length > 1 ? `Continue with ${ids.length} emails` : 'Continue'}</Button>
      </div>
    </div>
  );
}
