'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DRAFTS_EVENT } from '@/lib/autosave';
import { ApiError } from '@/lib/client-api';
import { cachedPage, loadPage, mailTime, rowsOf, stillIn, useMailbox, useMoves, walk, type MailRowData } from '@/lib/mailbox';
import { moves as isMove, type Action } from '@/lib/mail-actions';
import { useKind } from './KindContext';
import { openLabels, useMyLabels } from '@/lib/my-labels';
import { discardNewest, openFromDrafts } from '@/lib/open-draft';
import { poll } from '@/lib/poll';
import { openSnooze } from '@/lib/snoozed';
import { useKeys } from './Mailbox';
import { MailRows, type MailRow } from './MailList';
import { LABEL, SNOOZE, snoozable, StarButton, Tick, ToolButton, toolsFor, useMayTidy, useTidy } from './MailTools';
import { LabelChips } from './GmailLabels';
import { Glyph } from './Glyph';
import { Scheduled } from './Scheduled';
import { ConnectGmailButton } from './SignInButton';
import { Snoozed } from './Snooze';
import { BackButton } from './ThreadBar';
import { Loading, Notice, plural } from './ui';

const TITLE: Record<string, string> = { inbox: 'Inbox', starred: 'Starred', sent: 'Sent', drafts: 'Drafts', all: 'All mail', spam: 'Spam', trash: 'Trash' };
const EMPTY: Record<string, string> = { inbox: 'Your inbox is empty.', starred: 'Nothing starred. Star an email and it shows up here.', drafts: 'No drafts.' };

/** One Gmail conversation as a line in a list. `label` is the one whose list it is. */
export const mailRow = (r: MailRowData, box: string, label?: string): MailRow => ({
  id: r.id,
  href: r.contact ? `/c/${r.contact}` : `/mail/${r.id}`,
  tagging: { to: r.contact ? { contactId: r.contact } : { threadId: r.id }, title: r.subject },
  // Gmail having it is already said beside the name.
  draftKey: r.contact ?? (r.draft ? undefined : `mail.${r.id}`),
  unread: r.unread,
  starred: r.starred,
  who: (
    <>
      {box === 'sent' || box === 'drafts' ? `To: ${r.to || 'nobody yet'}` : r.who || (r.draft ? '' : 'Unknown')}
      {r.draft && <>{r.who && box !== 'drafts' ? ', ' : ' '}<span className="text-[#b80045]">Draft</span></>}
      {r.count > 1 && <span className="ml-1.5 text-xs font-normal text-muted">{r.count}</span>}
    </>
  ),
  what: (
    <>
      {r.contact && <span className="mr-2 rounded-[4px] bg-blush px-1.5 py-0.5 text-xs font-medium text-[#b80045]">SPARK</span>}
      <LabelChips ids={r.labels} except={label} />
      <span className={r.unread ? 'font-bold text-ink' : 'text-ink'}>{r.subject}</span>
      {r.snippet && <span className="font-normal text-muted"> - {r.snippet}</span>}
    </>
  ),
  when: mailTime(r.at),
});

/** Your whole Gmail, straight from Google. */
export function Inbox() {
  const params = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  if (!q && params.get('box') === 'scheduled') return <Scheduled />;
  if (!q && params.get('box') === 'snoozed') return <Snoozed row={(r) => mailRow(r, 'all')} />;
  const label = (!q && params.get('label')) || undefined;
  if (label) return <Folder key={label} box="label" q="" label={label} />;
  const box = TITLE[params.get('box') ?? ''] ? params.get('box')! : 'inbox';
  // A new folder or search starts on its first page.
  return <Folder key={`${box} ${q}`} box={box} q={q} />;
}

function Folder({ box, q, label }: { box: string; q: string; label?: string }) {
  const [trail, setTrail] = useState<string[]>([]);
  const token = trail.at(-1);
  const keyOf = (page?: string) => new URLSearchParams({ ...(label ? { label } : { box }), ...(q ? { q } : {}), ...(page ? { page } : {}) }).toString();
  const key = keyOf(token);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [busy, setBusy] = useState(false);
  useMailbox();
  const page = cachedPage(key);
  const moves = useMoves();
  const tidy = useTidy();
  const may = useMayTidy();
  const labelName = useMyLabels()?.find((l) => l.id === label)?.name;
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const lastPick = useRef('');

  const load = useCallback(async () => {
    setBusy(true);
    try {
      await loadPage(key);
      setError(null);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  }, [key]);
  useEffect(() => {
    void load();
    return poll(load, 45_000);
    // Once something has moved, the list has room for the next ones.
  }, [load, moves]);
  const { canTidy } = useKind().user;
  const router = useRouter();
  useEffect(() => {
    if (box !== 'drafts') return;
    const look = () => void load();
    window.addEventListener(DRAFTS_EVENT, look);
    return () => window.removeEventListener(DRAFTS_EVENT, look);
  }, [box, load]);
  const turnTo = (pages: string[]) => {
    setTrail(pages);
    setPicked(new Set());
  };
  // Everything on a later page was just moved away.
  const gone = !!page && !page.threads.length && trail.length > 0;
  useEffect(() => {
    if (gone) setTrail((t) => t.slice(0, -1));
  }, [gone]);
  const older = page?.next ? () => turnTo([...trail, page.next!]) : undefined;
  const newer = trail.length ? () => turnTo(trail.slice(0, -1)) : undefined;
  useKeys({ arrowright: older, arrowleft: newer });

  const earlier = trail.map((_, i) => cachedPage(keyOf(trail[i - 1])));
  const list = page ? rowsOf(page, earlier).filter((r) => stillIn(r, box, q) && (!label || r.labels.includes(label))) : [];
  const ids = list.map((r) => r.id).join(' ');
  useEffect(() => walk(ids ? ids.split(' ').map((id) => ({ id })) : []), [ids]);
  const from = earlier.reduce((n, p, i) => n + (p ? rowsOf(p, earlier.slice(0, i)).length : 0), 0) + 1;

  const chosen = list.filter((r) => picked.has(r.id));
  const pick = (id: string, range: boolean) => {
    const next = new Set(chosen.map((r) => r.id));
    const on = !next.has(id);
    const [a, b] = [list.findIndex((r) => r.id === lastPick.current), list.findIndex((r) => r.id === id)];
    for (const r of range && a >= 0 ? list.slice(Math.min(a, b), Math.max(a, b) + 1) : [list[b]]) if (on) next.add(r.id); else next.delete(r.id);
    lastPick.current = id;
    setPicked(next);
  };
  const act = (action: Action, on: MailRowData[]) => {
    void tidy(action, on);
    // After a star or a read mark the ticks stay, for the next thing.
    if (isMove(action)) setPicked(new Set());
  };
  const title = (on: MailRowData[]) => (on.length === 1 ? on[0].subject : plural(on.length, 'conversation'));
  // A draft is part of the conversation it answers, so these would do more than it looks.
  const more = (on: MailRowData[]) =>
    box === 'drafts' ? [] : [
      ...(snoozable(on).length ? [{ ...SNOOZE, run: () => { if (may()) openSnooze({ items: snoozable(on), title: title(snoozable(on)), picked: () => setPicked(new Set()) }); } }] : []),
      { ...LABEL, run: () => { if (may()) openLabels({ items: on, title: title(on) }); } },
    ];
  const star = (of: MailRowData[]): Action => (of.every((r) => r.starred) ? 'unstar' : 'star');
  const off = error instanceof ApiError && (error.code === 'E_GMAIL_NOT_CONNECTED' || error.code === 'E_GMAIL_AUTH');
  const rows = list.map((r): MailRow => {
    const meant = chosen.length ? chosen : [r];
    const discard = canTidy && box === 'drafts' ? () => void discardNewest(r.id) : undefined;
    return {
      ...mailRow(r, box, label),
      // An email nobody has sent yet is something to write, not to read.
      open: canTidy && r.draft && !r.count ? () => void openFromDrafts(r.id, () => router.push(`/mail/${r.id}`)) : undefined,
      discard,
      gmail: {
        title: r.subject,
        picked: picked.has(r.id),
        pick: (range) => pick(r.id, range),
        star: () => act(star([r]), [r]),
        // Tick it, or open it, for labels. There is only so much room at the end of a row.
        tools: [...toolsFor([r], box).map((t) => ({ ...t, run: () => act(t.action, [r]) })), ...more([r]).filter((t) => t.label === SNOOZE.label)],
        keys: { ...(discard && !chosen.length ? { '#': discard } : {}), x: () => pick(r.id, false), s: () => act(star(meant), meant), ...Object.fromEntries(toolsFor(meant, box).flatMap((t) => (t.k ? [[t.k.toLowerCase(), () => act(t.action, meant)]] : []))), ...Object.fromEntries(more(meant).map((t) => [t.k!.toLowerCase(), t.run])) },
      },
    };
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:pl-5 text-sm">
        {q && <BackButton home="/" className="-ml-2" />}
        {list.length > 0 && !off && <Tick on={chosen.length === list.length || (chosen.length > 0 && 'mixed')} label={chosen.length ? 'Select none' : 'Select all on this page'} className="-ml-2.5" onClick={() => setPicked(new Set(chosen.length ? [] : list.map((r) => r.id)))} />}
        {chosen.length > 0 && (
          <span role="toolbar" aria-label="For the selected conversations" className="flex items-center">
            {toolsFor(chosen, box).map((t) => <ToolButton key={t.label} tool={t} run={() => act(t.action, chosen)} />)}
            {more(chosen).map((t) => <ToolButton key={t.label} tool={t} run={t.run} />)}
            <StarButton on={chosen.every((r) => r.starred)} what="the selected conversations" onClick={() => act(star(chosen), chosen)} />
            <span role="status" className="ml-2 whitespace-nowrap text-[13px] text-muted max-sm:sr-only">{chosen.length} selected</span>
          </span>
        )}
        <h1 className={chosen.length ? 'sr-only' : 'min-w-0 truncate font-sans text-[15px] font-bold tracking-normal'}>{q ? `Results for "${q}"` : label ? (labelName ?? 'Label') : TITLE[box]}</h1>
        <button type="button" hidden={chosen.length > 0} aria-label="Refresh" title="Refresh" disabled={busy} onClick={() => void load()} className="ml-1 size-8 shrink-0 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06] [&:not([hidden])]:grid"><span className={busy ? 'animate-spin' : ''}><Glyph name="refresh" /></span></button>
        {(list.length > 0 || trail.length > 0) && (
          <span className={`ml-auto flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted ${chosen.length ? 'max-sm:hidden' : ''}`}>
            {list.length > 0 && <span className="mr-2">{from.toLocaleString()}–{(from + list.length - 1).toLocaleString()}{box === 'inbox' && !q && page && ` of ${page.counts.total.toLocaleString()}`}</span>}
            <button type="button" aria-label="Newer" title="Newer (←)" disabled={!newer} onClick={newer} className="grid size-8 place-items-center rounded-full hover:bg-black/[0.06] disabled:opacity-30 disabled:hover:bg-transparent"><Glyph name="left" /></button>
            <button type="button" aria-label="Older" title="Older (→)" disabled={!older} onClick={older} className="grid size-8 place-items-center rounded-full hover:bg-black/[0.06] disabled:opacity-30 disabled:hover:bg-transparent"><Glyph name="right" /></button>
          </span>
        )}
      </div>
      <div aria-busy={busy} className="min-h-0 flex-1 overflow-y-auto">
        {off ? (
          <div className="grid h-full place-items-center px-6 pb-16 text-center">
            <div>
              <p className="text-2xl font-bold tracking-[-0.02em]">See your Gmail here</p>
              <p className="mx-auto mb-6 mt-2 max-w-sm text-sm text-muted">Connect it once and your whole inbox shows up in SPARK. Only you can see it.</p>
              <ConnectGmailButton />
            </div>
          </div>
        ) : (
          <>
            {error && <div className="p-4"><Notice tone="red">{error.message}</Notice></div>}
            {!page && !error && <Loading what="your email" />}
            {page && <MailRows key={key} rows={rows} />}
            {page && !rows.length && page.threads.length > 0 && <Loading what="your email" />}
            {page && !rows.length && !page.threads.length && <p className="grid min-h-64 place-items-center px-6 text-sm text-muted">{q ? `Nothing in your Gmail matches "${q}".` : label ? 'Nothing has this label.' : (EMPTY[box] ?? 'Nothing here.')}</p>}
          </>
        )}
      </div>
    </div>
  );
}
