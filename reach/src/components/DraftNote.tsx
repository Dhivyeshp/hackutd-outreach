'use client';

import { glanceHtml } from '@/lib/letter';
import { adopt, keepOurs, type Saving } from '@/lib/autosave';
import { api } from '@/lib/client-api';
import type { Opened } from '@/lib/gmail-drafts';
import { sayLost } from '@/lib/open-draft';
import { say } from '@/lib/outbox';

const SAYS: Partial<Record<Saving, [string, string]>> = {
  saving: ['Saving', 'Saving to your Gmail drafts'],
  saved: ['Saved', 'Saved in your Gmail drafts'],
  failed: ['Not saved', "Gmail didn't take this. It is kept in this tab and tried again soon"],
};
/** Whether the email being written is in Gmail too. Quiet, like Gmail's own. */
export function DraftNote({ state }: { state: Saving }) {
  const [text, title] = SAYS[state] ?? ['', ''];
  return text ? <span title={title} className="whitespace-nowrap text-xs text-muted">{text}</span> : null;
}

/** The draft was changed, sent or deleted on another device. Nothing is written over until they choose. */
export function DraftChoice({ id, state, onTheirs, className = '' }: { id: string; state: Saving; onTheirs: () => void; className?: string }) {
  if (state !== 'changed' && state !== 'gone') return null;
  async function theirs() {
    try {
      const [d] = (await api<{ drafts: Opened[] }>(`/api/mail/drafts?key=${id}`)).drafts;
      if (!d) return say("It isn't in your Gmail any more. Keep this one, or discard it.", { tone: 'red' });
      if (!d.key) return say('That one has something in it that only Gmail can show.', { tone: 'red', href: `/mail/${d.thread}` });
      adopt(id, d, true);
      onTheirs();
      sayLost(d);
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    }
  }
  const button = 'font-semibold hover:underline';
  return (
    <div role="alert" className={`flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm ${className}`}>
      <p>{state === 'changed' ? 'This draft was changed somewhere else.' : 'This draft was sent or deleted somewhere else.'}</p>
      {state === 'changed' && <button type="button" className={button} onClick={() => void theirs()}>Use the other one</button>}
      <button type="button" className={button} onClick={() => void keepOurs(id)}>{state === 'changed' ? 'Keep this one' : 'Save it again'}</button>
    </div>
  );
}

/** A draft in a conversation that isn't in the reply box. */
export function DraftCard({ draft: d, alone, onContinue, onDiscard }: { draft: Opened; /** There is no other email around it, so its text already shows above. */ alone: boolean; onContinue?: () => void; onDiscard: () => void }) {
  const quiet = 'text-muted hover:text-ink hover:underline';
  return (
    <section aria-label="Draft" className="mt-3 rounded-xl bg-white px-5 py-4 text-sm shadow-[0_1px_3px_rgb(0_0_0/0.14),0_4px_12px_-4px_rgb(0_0_0/0.12)] ring-1 ring-black/5">
      <p className="break-words"><b className="font-medium text-[#b80045]">Draft</b>{d.to.length > 0 && <span className="ml-2 text-muted">to {d.to.join(', ')}</span>}</p>
      {!alone && <p className="mt-2 line-clamp-6 whitespace-pre-wrap break-words" dangerouslySetInnerHTML={{ __html: glanceHtml(d.text) }} />}
      {!onContinue && <p className="mt-2 text-muted">It has formatting, files or people on it that SPARK would lose, so it can only be finished in Gmail.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
        {onContinue ? <button type="button" className="font-semibold hover:underline" onClick={onContinue}>Continue writing</button> : <a className="font-semibold hover:underline" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/#drafts/${d.thread}`}>Finish it in Gmail</a>}
        <button type="button" className={quiet} onClick={onDiscard}>Discard</button>
      </div>
    </section>
  );
}
