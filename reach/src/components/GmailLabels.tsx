'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { relabel, type Labelled } from '@/lib/mailbox';
import { loadMyLabels, nested, newLabel, onOpenLabels, useMyLabels, type GmailLabel, type Labelling } from '@/lib/my-labels';
import { Glyph } from './Glyph';
import { attempt, useMayTidy } from './MailTools';
import { plural } from './ui';

/** In the colour it has in Gmail. Outlined, because that can be white. */
const Mark = ({ label }: { label: GmailLabel }) => <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] border border-black/25" style={{ background: label.color ?? '#d5d5da' }} />;
/** Outlined, where SPARK's tags are filled in, so the two can be told apart on one row. */
const outline = 'inline-flex items-center gap-1.5 rounded-full border border-black/20 bg-white text-xs font-medium text-[#3a3a42]';
const SHOWN = 3;

const on = (all: GmailLabel[] | null, ids: readonly string[]) => (all ?? []).filter((l) => ids.includes(l.id));

/** The labels on one email in a list. `except` is the one whose list it is. */
export function LabelChips({ ids, except }: { ids: readonly string[]; except?: string }) {
  const mine = on(useMyLabels(), ids).filter((l) => l.onMail && l.id !== except);
  return (
    <>
      {mine.slice(0, SHOWN).map((l) => <span key={l.id} title={`Gmail label: ${l.name}`} className={`mr-1.5 max-w-40 px-2 py-px align-middle ${outline}`}><Mark label={l} /><span className="truncate">{l.name}</span></span>)}
      {mine.length > SHOWN && <span className="mr-1.5 text-xs text-muted" title={mine.slice(SHOWN).map((l) => l.name).join(', ')}>+{mine.length - SHOWN}</span>}
    </>
  );
}

/** The labels on an open conversation, each with a way to take it off. */
export function LabelBar({ what }: { what: Labelling }) {
  const all = useMyLabels();
  const may = useMayTidy();
  return on(all, what.items.flatMap((i) => i.labels)).map((l) => (
    <span key={l.id} title={`Gmail label: ${l.name}`} className={`min-w-0 max-w-full pl-2 ${outline}`}>
      <Mark label={l} />
      <span className="truncate">{l.name}</span>
      <button type="button" aria-label={`Remove label ${l.name}`} onClick={() => may() && void attempt(relabel(what.items, { remove: [l.id] }, what.show))} className="-ml-1 py-0.5 pl-1 pr-2 opacity-60 hover:opacity-100">✕</button>
    </span>
  ));
}

const FEW = 5;
/** Your labels in the menu, after the team's tags. Someone with fifty sees the first few. */
export function LabelMenu({ current, go }: { current: string; go: () => void }) {
  const [more, setMore] = useState(false);
  const all = nested(useMyLabels() ?? []);
  if (!all.length) return null;
  const listed = all.filter((s) => s.label.inMenu);
  // Five and "1 more" would take as much room as six.
  const few = listed.slice(0, listed.length === FEW + 1 ? FEW + 1 : FEW);
  const shown = more ? all : all.filter((s) => few.includes(s) || current === hrefOf(s.label));
  return (
    <>
      <p className="pb-1.5 pl-4 pt-5 text-[13px] font-medium">Gmail labels</p>
      {shown.map(({ label, short, depth }) => {
        const here = current === hrefOf(label);
        return <Link key={label.id} href={hrefOf(label)} title={label.name} onClick={go} aria-current={here ? 'page' : undefined} style={{ paddingLeft: 20 + Math.min(depth, 4) * 14 }} className={`mb-0.5 flex h-9 items-center gap-4 rounded-full pr-4 ${here ? 'bg-[#ffd9e6] font-bold' : 'hover:bg-black/[0.06]'}`}><Mark label={label} /><span className="ml-1 truncate">{short}</span></Link>;
      })}
      {(more || shown.length < all.length) && <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="mb-0.5 flex h-9 w-full items-center gap-4 rounded-full px-4 hover:bg-black/[0.06]"><span className={more ? 'rotate-180' : ''}><Glyph name="more" /></span>{more ? 'Fewer labels' : plural(all.length - shown.length, 'more label')}</button>}
    </>
  );
}
const hrefOf = (l: GmailLabel) => `/?label=${l.id}`;

/** One picker for the whole app, for one conversation or all the ticked ones. */
export function LabelPicker() {
  const all = useMyLabels();
  const dialog = useRef<HTMLDialogElement>(null);
  const [what, setWhat] = useState<Labelling | null>(null);
  const [now, setNow] = useState<readonly Labelled[]>([]);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(
    () =>
      onOpenLabels((w) => {
        if (document.querySelector('dialog[open]')) return;
        setWhat(w);
        setNow(w.items);
        setQ('');
        setActive(0);
        setError('');
        dialog.current?.showModal();
        // They may have made one in Gmail since.
        loadMyLabels().catch((e: Error) => setError(e.message));
      }),
    [],
  );
  const name = q.trim().replace(/\s+/g, ' ');
  const found = (all ?? []).filter((l) => l.name.toLowerCase().includes(name.toLowerCase()));
  const canCreate = !!all && !!name && !all.some((l) => l.name.toLowerCase() === name.toLowerCase());
  const count = found.length + (canCreate ? 1 : 0);
  const at = Math.min(active, Math.max(count - 1, 0));
  const has = (l: GmailLabel): boolean | 'mixed' => {
    const n = now.filter((i) => i.labels.includes(l.id)).length;
    return n === 0 ? false : n === now.length || 'mixed';
  };
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  async function pick(i: number) {
    if (!what || busy || i >= count) return;
    setError('');
    setBusy(!found[i]);
    try {
      const label = found[i] ?? (await newLabel(name));
      if (!found[i]) {
        setQ('');
        setActive(0);
      }
      setBusy(false);
      await relabel(now, has(label) === true ? { remove: [label.id] } : { add: [label.id] }, (id, how) => {
        setNow((n) => n.map((x) => (x.id === id ? { ...x, labels: how(x.labels) } : x)));
        what.show?.(id, how);
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const row = (i: number) => `flex cursor-pointer items-center gap-3 px-5 py-2 ${i === at ? 'bg-[#f3f3f5]' : ''}`;

  return (
    <dialog ref={dialog} aria-label="Gmail labels" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="palette mx-auto mt-[14dvh] w-[min(24rem,calc(100vw-2rem))] rounded-xl bg-white p-0 text-ink shadow-2xl backdrop:bg-black/30">
      {what && (
        <>
          <p className="truncate px-5 pt-4 text-sm text-muted">{what.title}</p>
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="label-list"
            aria-activedescendant={count ? `label-${at}` : undefined}
            aria-label="Find or create a Gmail label"
            placeholder="Find or create a Gmail label"
            maxLength={225}
            className="w-full border-b border-line px-5 pb-3 pt-1.5 text-base !outline-none placeholder:text-[#767676]"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (count) setActive((at + (e.key === 'ArrowDown' ? 1 : count - 1)) % count);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                void pick(at);
              }
            }}
          />
          <ul ref={list} role="listbox" id="label-list" aria-label="Gmail labels" aria-multiselectable className="max-h-[45dvh] overflow-y-auto py-2 text-sm">
            {found.map((l, i) => {
              const is = has(l);
              return (
                <li key={l.id} id={`label-${i}`} role="option" aria-selected={is === true} onMouseMove={() => i !== at && setActive(i)} onClick={() => void pick(i)} className={row(i)}>
                  <Mark label={l} />
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  {is === 'mixed' ? <span className="text-xs text-muted">On some</span> : is && <Glyph name="approve" />}
                </li>
              );
            })}
            {canCreate && (
              <li id={`label-${found.length}`} role="option" aria-selected={false} onMouseMove={() => found.length !== at && setActive(found.length)} onClick={() => void pick(found.length)} className={row(found.length)}>
                <span aria-hidden className="w-2.5 text-center text-base leading-none">+</span><span className="min-w-0 break-words">Create &quot;{name}&quot;</span>
              </li>
            )}
            {!count && <li className="px-5 py-2 text-muted">{all ? 'No labels yet. Type a name to make the first one.' : error ? "Your labels can't be reached right now." : 'Loading your labels…'}</li>}
          </ul>
          <div className="flex items-center justify-between gap-4 border-t border-line px-5 py-3 text-xs text-muted">
            {error ? <span role="alert" className="text-red-700">{error}</span> : <span>These are in your own Gmail and only you see them. SPARK&apos;s tags (L) are the team&apos;s.</span>}
            <button type="button" onClick={() => dialog.current?.close()} className="shrink-0 rounded-full bg-ink px-4 py-1.5 text-sm font-medium text-white">Done</button>
          </div>
        </>
      )}
    </dialog>
  );
}
