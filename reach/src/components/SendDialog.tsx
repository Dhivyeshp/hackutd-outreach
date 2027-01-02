'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { SkipReason } from '@/lib/batch';
import { api } from '@/lib/client-api';
import { EmailPreview } from './EmailPreview';
import { useKind } from './KindContext';
import { Button, Notice, Status, Tabs, inputCls, plural } from './ui';

export interface Preview {
  variant: 'A' | 'B';
  to: string;
  from: string;
  subject: string;
  text: string;
  html: string;
  isHtmlTemplate: boolean;
}
interface Plan {
  needsApproval: boolean;
  total: number;
  skipped: Partial<Record<SkipReason, number>>;
  senders: { id: string; name: string; email: string; count: number; note: string | null }[];
  ab: { percentB: number } | null;
  previews: Preview[];
  attachments: string[];
}

export const SKIP_TEXT: Record<SkipReason, string> = {
  in_review: 'already waiting for approval',
  already_sent: 'already emailed or queued from SPARK',
  already_contacted: 'marked Reached out or Ghosted',
  in_conversation: 'marked Interested, Confirmed or Rejected',
  no_owner: 'with no POC to send from',
  sender_blocked: "whose POC hasn't connected Gmail",
  no_email: 'with no email address',
  not_verified: 'with an unverified address (allow these on the Template page)',
};

/** Last look before sending: how many, from whose inbox, and what the email says. */
export function SendDialog({ ids, onClose, onSent }: { ids: string[]; onClose: () => void; onSent: () => void }) {
  const { kind } = useKind();
  const ref = useRef<HTMLDialogElement>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [includeContacted, setInclude] = useState(false);
  const [name, setName] = useState('');
  const [version, setVersion] = useState<'A' | 'B'>('A');
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState<number | null>(null);
  const [error, setError] = useState('');
  // Held from when the dialog opened: sending clears the selection behind it.
  const [selection] = useState(ids);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  useEffect(() => {
    let live = true;
    setPlan(null);
    api<Plan>('/api/contacts/send', { body: { kind, ids: selection, includeContacted, dryRun: true } })
      .then((p) => live && setPlan(p))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [kind, selection, includeContacted]);

  async function send() {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ queued: number }>('/api/contacts/send', { body: { kind, ids: selection, includeContacted, name, dryRun: false } });
      setQueued(r.queued);
      onSent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const preview = plan?.previews.find((p) => p.variant === version) ?? plan?.previews[0];
  const skipped = Object.entries(plan?.skipped ?? {}) as [SkipReason, number][];
  const active = plan?.senders.filter((s) => s.count > 0) ?? [];

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="send-title" className="m-auto w-[min(960px,calc(100vw-2rem))] rounded-xl p-0 text-ink backdrop:bg-black/40">
      <div className="flex max-h-[88vh] flex-col">
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 id="send-title" className="font-semibold">
            {queued !== null ? `${plural(queued, 'email')} ${plan?.needsApproval ? 'sent to your lead' : 'on the way'}` : plan ? `Email ${plural(plan.total, 'contact')}` : 'Checking your selection…'}
          </h2>
          <button type="button" className="text-sm text-muted hover:text-ink" onClick={() => ref.current?.close()}>
            Close
          </button>
        </div>

        <div className="min-h-40 overflow-y-auto px-5 py-4">
          {error && <Notice tone="red">{error}</Notice>}
          {queued !== null ? (
            <div className="space-y-3 text-sm">
              <p>{plan?.needsApproval ? 'A team lead looks them over first. Once approved they show up under Needs you, where you send them right away or pick a time. If anything comes back, you see why there too.' : "They go out one at a time, a few seconds apart, from each POC's inbox."}</p>
              <p>
                <Link href="/activity" className="font-medium underline decoration-scarlet decoration-2 underline-offset-4">{plan?.needsApproval ? 'See where they are' : 'Watch them send'}</Link>
              </p>
            </div>
          ) : (
            plan && (
              <div className="grid gap-6 md:grid-cols-[280px_1fr]">
                <div className="space-y-5 text-sm">
                  {active.length > 0 && (
                    <div>
                      <h3 className="mb-1.5 font-semibold">Sent from</h3>
                      <ul className="divide-y divide-line border-y border-line">
                        {active.map((s) => (
                          <li key={s.id} className="py-1.5">
                            <div className="flex justify-between gap-3">
                              <span className="truncate" title={s.email}>{s.name}</span>
                              <span className="tabular-nums">{s.count}</span>
                            </div>
                            {s.note && <Status tone="amber"><span className="whitespace-normal text-xs text-muted">Will wait: {s.note}</span></Status>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {skipped.length > 0 && (
                    <div>
                      <h3 className="mb-1.5 font-semibold">Left out</h3>
                      <ul className="space-y-1 text-muted">
                        {skipped.map(([why, n]) => <li key={why}>{n} {SKIP_TEXT[why]}</li>)}
                      </ul>
                    </div>
                  )}
                  {(includeContacted || !!plan.skipped.already_contacted) && (
                    <label className="flex gap-2">
                      <input type="checkbox" checked={includeContacted} onChange={(e) => setInclude(e.target.checked)} />
                      Also email people marked Reached out or Ghosted
                    </label>
                  )}
                  {plan.ab && <p>A/B test is on: {100 - plan.ab.percentB}% get version A, {plan.ab.percentB}% get version B, split evenly within each POC.</p>}
                  <label className="block">
                    <span className="mb-1 block font-semibold">Name this send</span>
                    <input className={inputCls} maxLength={80} placeholder="Optional, e.g. Spring wave 1" value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                </div>
                <div className="min-w-0">
                  {preview ? (
                    <div className="space-y-3">
                      {plan.previews.length > 1 && <Tabs label="Version" value={version} onChange={setVersion} items={[{ value: 'A', label: 'Version A' }, { value: 'B', label: 'Version B' }]} />}
                      <div className="text-sm">
                        <div className="text-muted">From {preview.from} to {preview.to}</div>
                        <div className="font-semibold">{preview.subject}</div>
                      </div>
                      <EmailPreview html={preview.html} text={preview.text} isHtmlTemplate={preview.isHtmlTemplate} height={380} />
                      {plan.attachments.length > 0 && <p className="text-sm text-muted">Attached: {plan.attachments.join(', ')}</p>}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">Nobody in this selection can be emailed.</p>
                  )}
                </div>
              </div>
            )
          )}
        </div>

        {queued === null && (
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <Button variant="secondary" onClick={() => ref.current?.close()}>Cancel</Button>
            <Button disabled={busy || !plan?.total} onClick={send}>
              {busy ? 'One moment…' : !plan ? 'Send' : plan.needsApproval ? `Send ${plural(plan.total, 'email')} to your lead for approval` : `Send ${plural(plan.total, 'email')}`}
            </Button>
          </div>
        )}
      </div>
    </dialog>
  );
}
