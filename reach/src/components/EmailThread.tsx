'use client';

import { useState } from 'react';
import type { Email } from '@/lib/conversation';
import { mailTime } from '@/lib/mailbox';
import { glanceHtml } from '@/lib/letter';
import { openDraft } from '@/lib/draft';
import { say } from '@/lib/outbox';
import { EmailBody, Pictures } from './EmailBody';
import { FileLinks } from './FileLinks';
import { Glyph } from './Glyph';

export type ThreadEmail = Omit<Email, 'at'> & { at: string };

/** Opens a new email that carries this one. */
export function forward(e: ThreadEmail) {
  try {
    openDraft({ subject: `Fwd: ${e.subject.replace(/^(\s*fwd?:\s*)+/i, '')}`.trim(), forward: { id: e.id, from: nameIn(e.from), files: e.files.map((f) => f.name) } });
  } catch (err) {
    say((err as Error).message, { tone: 'red' });
  }
}
const nameIn = (from: string) => from.replace(/\s*<.*>$/, '').replace(/^"|"$/g, '');
const COLOURS = ['#6c17fe', '#c2185b', '#00796b', '#b45309', '#1d4ed8', '#7c3aed', '#be123c', '#15803d'];
const colourOf = (s: string) => COLOURS[[...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % COLOURS.length];

const Face = ({ name }: { name: string }) => <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full text-sm font-medium text-white" style={{ background: colourOf(name) }}>{(name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase()}</span>;

/** The emails of one conversation, oldest first. Long ones fold to a line per older email, like any inbox. */
export function EmailThread({ emails, mine, outgoing, canForward = false }: { emails: ThreadEmail[]; mine: string; outgoing?: string; /** They are in your own Gmail. */ canForward?: boolean }) {
  const [shown, setShown] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const hides = !all && emails.length > 5;
  return (
    <>
      {emails.map((e, i) => {
        const from = e.mine ? mine : nameIn(e.from);
        // Long ones open with only the newest email spread out, and the middle put away, so it's right there.
        const folded = i < emails.length - (emails.length > 3 ? 1 : 2) && !shown.includes(e.id);
        if (folded && hides && i > 0 && i < emails.length - 2)
          return i === 1 ? <button key={e.id} type="button" onClick={() => setAll(true)} className="flex w-full items-center gap-4 border-b border-line px-1 py-2 text-left text-sm text-muted hover:bg-wash"><span className="grid size-9 place-items-center rounded-full bg-wash text-xs tabular-nums">{emails.length - 3}</span>Show older emails</button> : null;
        if (folded)
          return (
            <button key={e.id} type="button" onClick={() => setShown([...shown, e.id])} className="flex w-full items-center gap-4 border-b border-line px-1 py-3 text-left text-sm hover:bg-wash">
              <Face name={from} />
              <b className="w-24 shrink-0 lg:w-32 truncate font-bold">{from}</b>
              <span className="min-w-0 flex-1 truncate text-muted">{e.text.replace(/\s+/g, ' ').slice(0, 200)}</span>
              <span className="shrink-0 text-xs text-muted">{mailTime(e.at)}</span>
            </button>
          );
        return (
          <article key={e.id} className="flex gap-4 border-b border-line px-1 py-4 last:border-b-0">
            <Face name={from} />
            <div className="min-w-0 flex-1">
              <p className="flex items-baseline gap-4 leading-tight">
                <b className="mr-auto min-w-0 truncate text-sm font-bold">{from}</b>
                <span className="shrink-0 text-xs text-muted" title={new Date(e.at).toLocaleString()}>{mailTime(e.at)}{e.automatic && ', automatic reply'}</span>
                {canForward && e.id && <button type="button" aria-label={`Forward the email from ${from}`} title="Forward" onClick={() => forward(e)} className="-my-2 -ml-2 grid size-8 shrink-0 self-center place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06] [&_svg]:size-4"><Glyph name="forward" /></button>}
              </p>
              {e.to && <p className="mb-3 truncate text-xs text-muted" title={e.to}>to {e.to.split(',').map((t) => nameIn(t.trim())).join(', ')}{e.cc && <span title={e.cc}>, cc {e.cc.split(',').map((t) => nameIn(t.trim())).join(', ')}</span>}</p>}
              <EmailBody html={e.html} text={e.text} forwarded={e.forwarded} from={from} />
              <Pictures items={e.pictures} />
              <FileLinks files={e.files} />
            </div>
          </article>
        );
      })}
      {outgoing && (
        <article className="flex gap-4 px-1 py-4">
          <Face name="You" />
          <div className="min-w-0 flex-1">
            <p className="mb-2 flex items-baseline justify-between gap-4"><b className="text-sm font-bold">You</b><span className="shrink-0 text-xs text-muted">sending…</span></p>
            <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-muted [&_a]:underline" dangerouslySetInnerHTML={{ __html: glanceHtml(outgoing) }} />
          </div>
        </article>
      )}
    </>
  );
}
