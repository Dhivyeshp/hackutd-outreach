'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/lib/client-api';
import { cachedPage, loadPage, mailTime, rowsOf, walk, type MailRowData, type Page } from '@/lib/mailbox';
import { poll } from '@/lib/poll';
import { useKeys } from './Mailbox';
import { MailRows, type MailRow } from './MailList';
import { Glyph } from './Glyph';
import { Scheduled } from './Scheduled';
import { ConnectGmailButton } from './SignInButton';
import { BackButton } from './ThreadBar';
import { Loading, Notice } from './ui';

const TITLE: Record<string, string> = { inbox: 'Inbox', starred: 'Starred', sent: 'Sent', drafts: 'Drafts', all: 'All mail', spam: 'Spam', trash: 'Trash' };
const EMPTY: Record<string, string> = { inbox: 'Your inbox is empty.', starred: 'Nothing starred. Star an email in Gmail and it shows up here.', drafts: 'No drafts.' };

/** One Gmail conversation as a line in a list. */
export const mailRow = (r: MailRowData, box: string): MailRow => ({
  id: r.id,
  href: r.contact ? `/c/${r.contact}` : `/mail/${r.id}`,
  tagging: { to: r.contact ? { contactId: r.contact } : { threadId: r.id }, title: r.subject },
  draftKey: r.contact ?? `mail.${r.id}`,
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
  const box = TITLE[params.get('box') ?? ''] ? params.get('box')! : 'inbox';
  // A new folder or search starts on its first page.
  return <Folder key={`${box} ${q}`} box={box} q={q} />;
}

function Folder({ box, q }: { box: string; q: string }) {
  const [trail, setTrail] = useState<string[]>([]);
  const token = trail.at(-1);
  const keyOf = (page?: string) => new URLSearchParams({ box, ...(q ? { q } : {}), ...(page ? { page } : {}) }).toString();
  const key = keyOf(token);
  const [loaded, setLoaded] = useState<{ key: string; page: Page } | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [busy, setBusy] = useState(false);
  const page = loaded?.key === key ? loaded.page : cachedPage(key);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const next = await loadPage(key);
      setLoaded({ key, page: next });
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
  }, [load]);
  useEffect(() => {
    if (page) walk(page);
  }, [page]);
  const older = page?.next ? () => setTrail([...trail, page.next!]) : undefined;
  const newer = trail.length ? () => setTrail(trail.slice(0, -1)) : undefined;
  useKeys({ arrowright: older, arrowleft: newer });

  const earlier = trail.map((_, i) => cachedPage(keyOf(trail[i - 1])));
  const list = page ? rowsOf(page, earlier) : [];
  const from = earlier.reduce((n, p, i) => n + (p ? rowsOf(p, earlier.slice(0, i)).length : 0), 0) + 1;
  const rows = list.map((r) => mailRow(r, box));
  const off = error instanceof ApiError && (error.code === 'E_GMAIL_NOT_CONNECTED' || error.code === 'E_GMAIL_AUTH');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4 md:pl-5 text-sm">
        {q && <BackButton home="/" className="-ml-2" />}
        <h1 className="font-sans text-[15px] font-bold tracking-normal">{q ? `Results for "${q}"` : TITLE[box]}</h1>
        <button type="button" aria-label="Refresh" title="Refresh" disabled={busy} onClick={() => void load()} className="ml-1 grid size-8 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06]"><span className={busy ? 'animate-spin' : ''}><Glyph name="refresh" /></span></button>
        {(list.length > 0 || trail.length > 0) && (
          <span className="ml-auto flex items-center gap-1 text-xs tabular-nums text-muted">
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
            {page && !rows.length && <p className="grid min-h-64 place-items-center px-6 text-sm text-muted">{q ? `Nothing in your Gmail matches "${q}".` : (EMPTY[box] ?? 'Nothing here.')}</p>}
          </>
        )}
      </div>
    </div>
  );
}
