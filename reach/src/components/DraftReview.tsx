'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client-api';
import { EmailPreview } from './EmailPreview';
import { KIND_LABEL } from '@/lib/kind';
import { useKind } from './KindContext';
import { PageTitle } from './Shell';
import { Loading, Button, Notice, Status, Tabs } from './ui';

type View = 'drafts' | 'queued';
type Decision = 'approve' | 'skip' | 'hold';
type Body = { ids: string[]; decision: Decision } | { all: true; decision: 'approve' | 'hold' };

interface Draft {
  id: string;
  to: string;
  name: string;
  subject: string;
  text: string;
  html: string;
  isHtmlTemplate: boolean;
  inReview: boolean;
  variant: 'A' | 'B' | null;
}
interface Page {
  view: View;
  needsApproval: boolean;
  counts: { drafts: number; queued: number; reviewed: number; reviewFirst: number };
  nextCursor: string | null;
  drafts: Draft[];
}

export function DraftReview() {
  const { kind } = useKind();
  const [view, setView] = useState<View>('drafts');
  const [page, setPage] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (v: View) => {
    try {
      setPage(await api<Page>(`/api/organizer/drafts?view=${v}&kind=${kind}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [kind]);
  useEffect(() => {
    void load(view);
  }, [load, view]);

  async function decide(body: Body, done: string) {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ updated: number }>('/api/organizer/drafts', { body: { ...body, kind } });
      setMsg(`${r.updated} ${done}`);
      await load(view);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!page) return error ? <Notice tone="red">{error}</Notice> : <Loading what="drafts" />;

  const done = page.needsApproval ? 'sent to your team lead for approval.' : 'approved. They send during your next send window.';
  const queuedView = view === 'queued';
  const kindWord = KIND_LABEL[kind].toLowerCase();
  const canApproveAll = page.counts.reviewed >= page.counts.reviewFirst && page.counts.drafts > page.drafts.length;
  const stillToReview = Math.max(0, page.counts.reviewFirst - page.counts.reviewed);

  return (
    <div className="space-y-5">
      <PageTitle>Review drafts</PageTitle>
      {error && <Notice tone="red">{error}</Notice>}
      {msg && <Notice tone="green">{msg}</Notice>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          label="Drafts"
          value={view}
          onChange={(v) => {
            setMsg('');
            setPage(null);
            setView(v);
          }}
          items={[
            { value: 'drafts', label: 'To review', count: page.counts.drafts },
            { value: 'queued', label: page.needsApproval ? 'Handed in, not sent yet' : 'Approved, not sent yet', count: page.counts.queued },
          ]}
        />
        {queuedView && page.counts.queued > 0 && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => window.confirm(`Pull all ${page.counts.queued} queued emails back to drafts? Sending stops until you approve them again.`) && decide({ all: true, decision: 'hold' }, 'pulled back to drafts.')}
          >
            Pull all {page.counts.queued} back to drafts
          </Button>
        )}
        {!queuedView && page.drafts.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => decide({ ids: page.drafts.map((d) => d.id), decision: 'approve' }, done)}>
              Approve these {page.drafts.length}
            </Button>
            {canApproveAll && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  window.confirm(`Approve all ${page.counts.drafts} remaining ${kindWord} emails? ${page.needsApproval ? 'Your team lead approves them before they send' : 'They send during your send windows'}, and you can still pull them back before they go.`) &&
                  decide({ all: true, decision: 'approve' }, done)
                }
              >
                Approve all {page.counts.drafts}
              </Button>
            )}
          </div>
        )}
      </div>

      <p className="text-sm text-muted">
        {queuedView
          ? page.needsApproval
            ? 'Marked emails wait for your team lead. The rest are approved and will send on their own. Pull any back or skip them here.'
            : 'These are approved and will send automatically. A send run may take some at any moment. Pull any back or skip them here.'
          : stillToReview > 0
            ? `Nothing is sent until you approve it. Look through and approve ${stillToReview} more ${kindWord} email${stillToReview === 1 ? '' : 's'} first, then you can approve the rest at once.`
            : 'Nothing is sent until you approve it. You have reviewed enough to approve everything that is left at once.'}
      </p>

      {page.drafts.length === 0 && (
        <div className="space-y-2">
          <p className="text-sm text-muted">{queuedView ? 'Nothing is waiting in the queue.' : 'No drafts to review.'}</p>
          {!queuedView && page.counts.queued > 0 && (
            <button onClick={() => setView('queued')} className="text-sm font-medium underline decoration-scarlet decoration-2 underline-offset-4">
              {page.counts.queued} already approved, see them
            </button>
          )}
          <Link href="/" className="block text-sm font-medium underline decoration-scarlet decoration-2 underline-offset-4">
            Back to outreach
          </Link>
        </div>
      )}

      {page.drafts.map((d) => (
        <article key={d.id} className="space-y-3 border-t border-line pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-muted">
                To: {d.to}
                {d.inReview && <Status tone="amber">Needs approval</Status>}
                {d.variant && <span>Version {d.variant}, {d.isHtmlTemplate ? 'HTML' : 'plain text'}</span>}
              </div>
              <div className="truncate font-semibold">{d.subject}</div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => decide({ ids: [d.id], decision: 'skip' }, 'skipped.')}>
                Skip
              </Button>
              {queuedView ? (
                <Button variant="secondary" disabled={busy} onClick={() => decide({ ids: [d.id], decision: 'hold' }, 'pulled back to drafts.')}>
                  Pull back
                </Button>
              ) : (
                <Button disabled={busy} onClick={() => decide({ ids: [d.id], decision: 'approve' }, done)}>
                  Approve
                </Button>
              )}
            </div>
          </div>
          <EmailPreview html={d.html} text={d.text} isHtmlTemplate={d.isHtmlTemplate} />
        </article>
      ))}
    </div>
  );
}
