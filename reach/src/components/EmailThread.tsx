'use client';

import { useState } from 'react';
import type { Email } from '@/lib/conversation';
import { mailTime } from '@/lib/mailbox';
import { EmailBody, Pictures } from './EmailBody';

export type ThreadEmail = Omit<Email, 'at'> & { at: string };

const nameIn = (from: string) => from.replace(/\s*<.*>$/, '').replace(/^"|"$/g, '');
const COLOURS = ['#6c17fe', '#c2185b', '#00796b', '#b45309', '#1d4ed8', '#7c3aed', '#be123c', '#15803d'];
const colourOf = (s: string) => COLOURS[[...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLOURS.length];

const Face = ({ name }: { name: string }) => <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full text-sm font-medium text-white" style={{ background: colourOf(name) }}>{(name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase()}</span>;

/** The emails of one conversation, oldest first. Long ones fold to a line per older email, like any inbox. */
export function EmailThread({ emails, mine, outgoing }: { emails: ThreadEmail[]; mine: string; outgoing?: string }) {
  const [shown, setShown] = useState<string[]>([]);
  return (
    <>
      {emails.map((e, i) => {
        const from = e.mine ? mine : nameIn(e.from);
        if (i < emails.length - 2 && !shown.includes(e.id))
          return (
            <button key={e.id} type="button" onClick={() => setShown([...shown, e.id])} className="flex w-full items-center gap-4 border-b border-line px-1 py-3 text-left text-sm hover:bg-wash">
              <Face name={from} />
              <b className="w-32 shrink-0 truncate font-bold">{from}</b>
              <span className="min-w-0 flex-1 truncate text-muted">{e.text.replace(/\s+/g, ' ').slice(0, 200)}</span>
              <span className="shrink-0 text-xs text-muted">{mailTime(e.at)}</span>
            </button>
          );
        return (
          <article key={e.id} className="flex gap-4 border-b border-line px-1 py-4 last:border-b-0">
            <Face name={from} />
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline justify-between gap-4 leading-tight">
                <b className="min-w-0 truncate text-sm font-bold">{from}</b>
                <span className="shrink-0 text-xs text-muted" title={new Date(e.at).toLocaleString()}>{mailTime(e.at)}{e.automatic && ', automatic reply'}</span>
              </p>
              {e.to && <p className="mb-3 truncate text-xs text-muted" title={e.to}>to {e.to.split(',').map((t) => nameIn(t.trim())).join(', ')}</p>}
              <EmailBody html={e.html} text={e.text} forwarded={e.forwarded} from={from} />
              <Pictures items={e.pictures} />
              {e.attachments.length > 0 && <p className="mt-2 text-sm text-muted">Attached: {e.attachments.join(', ')}. Open it in Gmail.</p>}
            </div>
          </article>
        );
      })}
      {outgoing && (
        <article className="flex gap-4 px-1 py-4">
          <Face name="You" />
          <div className="min-w-0 flex-1">
            <p className="mb-2 flex items-baseline justify-between gap-4"><b className="text-sm font-bold">You</b><span className="shrink-0 text-xs text-muted">sending…</span></p>
            <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-muted">{outgoing}</div>
          </div>
        </article>
      )}
    </>
  );
}
