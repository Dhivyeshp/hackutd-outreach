'use client';

import { useEffect, useRef, useState } from 'react';
import { loadRows, rowFor, useMailbox, walk, type Held, type MailRowData } from '@/lib/mailbox';
import { hush, say } from '@/lib/outbox';
import { poll } from '@/lib/poll';
import { freshTimes, loadSnoozed, onOpenSnooze, openSnooze, snooze, useSnoozed, type Snoozing } from '@/lib/snoozed';
import { forInput, sayWhen } from '@/lib/when';
import { MailRows, type MailRow } from './MailList';
import { attempt, useMayTidy, useTidy } from './MailTools';
import { ConnectGmailButton } from './SignInButton';
import { Button, inputCls, Loading, Notice, plural } from './ui';

function putAway(items: readonly Held[], at: string) {
  const { done, undo } = snooze(items, at);
  void attempt(done, { not: 'Not snoozed.' });
  say(`${items.length === 1 ? 'Conversation' : plural(items.length, 'conversation')} snoozed until ${sayWhen(at)}.`, { undo: () => { hush(); void attempt(undo()); } });
}

/** One picker for the whole app, for one conversation or all the ticked ones. */
export function SnoozePicker() {
  const { quick, error } = useSnoozed();
  const dialog = useRef<HTMLDialogElement>(null);
  const [what, setWhat] = useState<Snoozing | null>(null);
  const [at, setAt] = useState<string | null>(null);
  useEffect(
    () =>
      onOpenSnooze((w) => {
        if (document.querySelector('dialog[open]')) return;
        freshTimes();
        setAt(null);
        setWhat(w);
        dialog.current?.showModal();
      }),
    [],
  );
  const pick = (when: string) => {
    dialog.current?.close();
    putAway(what!.items, when);
    what!.picked?.();
  };
  const row = 'flex w-full items-baseline justify-between gap-6 px-5 py-2.5 text-left hover:bg-[#f3f3f5] focus-visible:bg-[#f3f3f5] !outline-none';
  return (
    <dialog
      ref={dialog}
      aria-label="Snooze"
      onClose={() => setWhat(null)}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      onKeyDown={(e) => {
        if (at !== null || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
        e.preventDefault();
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')];
        all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : all.length - 1) + all.length) % all.length]?.focus();
      }}
      className="palette mx-auto mt-[14dvh] w-[min(24rem,calc(100vw-2rem))] rounded-xl bg-white p-0 text-ink shadow-2xl backdrop:bg-black/30"
    >
      {what && (
        <div className="py-2 text-sm">
          <p className="truncate px-5 pt-2 text-muted">{what.title}</p>
          <p className="px-5 pb-2 pt-0.5 text-base font-bold">Snooze until</p>
          {at === null ? (
            <div role="menu" aria-label="Snooze until">
              {quick.map((q, i) => <button key={q.at} type="button" role="menuitem" autoFocus={i === 0} className={row} onClick={() => pick(q.at)}><span>{q.label}</span><span className="text-muted">{sayWhen(q.at).replace(':00', '')}</span></button>)}
              <button type="button" role="menuitem" autoFocus={!quick.length} className={row} onClick={() => setAt(forInput(quick[0]?.at ?? new Date().toISOString()))}>Pick a date and time</button>
              {!quick.length && error && <p role="alert" className="px-5 py-2 text-red-700">{error}</p>}
            </div>
          ) : (
            <form className="space-y-2 px-5 pb-3 pt-1" onSubmit={(e) => { e.preventDefault(); pick(new Date(at).toISOString()); }}>
              <input type="datetime-local" required autoFocus step={900} aria-label="When it comes back" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} />
              <p className="text-xs text-muted">Any day in the next 60, from 8am to 6:45pm Central.</p>
              <div className="flex gap-2 pt-1"><Button type="submit" disabled={!at}>Snooze</Button><Button variant="secondary" onClick={() => setAt(null)}>Back</Button></div>
            </form>
          )}
        </div>
      )}
    </dialog>
  );
}

/** Above a conversation that is snoozed. */
export function SnoozedNote({ state, unsnooze }: { state: Held; unsnooze: () => void }) {
  const nap = useSnoozed().list?.find((n) => n.id === state.id);
  if (!nap || state.place !== 'archive') return null;
  return <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[#fdf3e7] px-3.5 py-2 text-sm">Snoozed until {sayWhen(nap.at)}.<button type="button" className="font-medium underline underline-offset-2" onClick={unsnooze}>Unsnooze</button></p>;
}

const STEP = 30;
/** What you snoozed, the next one back first. `row` draws an email as every other list does. */
export function Snoozed({ row }: { row: (r: MailRowData) => MailRow }) {
  const { list, error } = useSnoozed();
  const tidy = useTidy();
  const may = useMayTidy();
  const [show, setShow] = useState(STEP);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState('');
  useMailbox();
  useEffect(() => {
    void loadSnoozed();
    return poll(loadSnoozed, 60_000);
  }, []);
  const ids = list?.slice(0, show).map((n) => n.id).join(' ');
  useEffect(() => {
    if (ids === undefined) return;
    let stale = false;
    const done = (why: string) => {
      if (stale) return;
      setReady(true);
      setProblem(why);
    };
    loadRows(ids ? ids.split(' ') : []).then(() => done(''), (e: Error) => done(e.message));
    return () => {
      stale = true;
    };
  }, [ids]);

  // One they answered is back in the inbox already, and one that was deleted isn't coming back.
  const away = (list ?? []).flatMap((n) => {
    const r = rowFor(n.id);
    return r?.place === 'archive' ? [{ r, at: n.at }] : [];
  });
  const order = away.map((a) => a.r.id).join(' ');
  useEffect(() => walk(order ? order.split(' ').map((id) => ({ id })) : []), [order]);
  const rows = away.map(({ r, at }): MailRow => {
    const m = row(r);
    return { ...m, what: <><span className="mr-2 font-medium text-[#a3480c]">{new Date(at) <= new Date() ? 'Back in a few minutes' : sayWhen(at).replace(/^t/, 'T')}</span>{m.what}</> };
  });
  const actionsFor = (id: string) => {
    const { r } = away.find((a) => a.r.id === id)!;
    return [
      { k: 'H', label: 'Change time', run: () => void (may() && openSnooze({ items: [r], title: r.subject })) },
      { k: 'B', label: 'Unsnooze', run: () => void tidy('inbox', [r]) },
    ];
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-line px-4 md:pl-5"><h1 className="font-sans text-[15px] font-bold tracking-normal">Snoozed</h1></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(error || problem) && <div className="space-y-3 p-4"><Notice tone="red">{error || problem}</Notice>{/E_GMAIL_(NOT_CONNECTED|AUTH)/.test(problem) && <ConnectGmailButton />}</div>}
        {!ready && !error ? <Loading what="snoozed emails" /> : <MailRows rows={rows} actionsFor={actionsFor} />}
        {ready && list && list.length > show && <p className="px-5 py-4 text-sm"><button type="button" className="font-medium hover:underline" onClick={() => setShow(show + STEP)}>Show more</button></p>}
        {ready && !problem && !rows.length && <p className="grid min-h-64 place-items-center px-6 text-center text-sm text-muted">Nothing snoozed. Point at an email and press H to have it come back later.</p>}
      </div>
    </div>
  );
}
