'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client-api';
import { isAuto, KIND_LABEL, TEAM, type Kind } from '@/lib/kind';
import { useKind } from './KindContext';
import { Facts, KeyButton, Letter, Mailbox, useKeys } from './Mailbox';
import { BackButton } from './ThreadBar';
import { Loading, Button, Notice, Tabs } from './ui';

type View = 'drafts' | 'queued';
type Decision = 'approve' | 'skip' | 'hold';
type Body = { ids: string[]; decision: Decision } | { all: true; decision: 'approve' | 'hold' };

interface Draft {
  id: string;
  to: string;
  name: string;
  org: string;
  notes: string;
  subject: string;
  text: string;
  html: string;
  isHtmlTemplate: boolean;
  attachments: string[];
  inReview: boolean;
  approved: boolean;
  variant: 'A' | 'B' | null;
}
interface Page {
  view: View;
  needsApproval: boolean;
  counts: { drafts: number; queued: number; reviewed: number; reviewFirst: number };
  nextCursor: string | null;
  drafts: Draft[];
}

/** Logistics writes its emails by hand, so there are never drafts to read for it. */
export function DraftReview() {
  const { kind } = useKind();
  return isAuto(kind) ? <Drafts kind={kind} /> : <p className="p-6 text-sm text-muted">{TEAM[kind].name} writes its emails by hand, so there are no drafts to review.</p>;
}

function Drafts({ kind }: { kind: Kind }) {
  const [view, setView] = useState<View>('drafts');
  const [page, setPage] = useState<Page | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpen] = useState('');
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

  const items = page?.drafts ?? [];
  const at = Math.max(0, items.findIndex((d) => d.id === openId));
  const open = items[at];
  const queuedView = view === 'queued';
  const done = page?.needsApproval ? 'sent to a team lead for approval.' : 'approved. They send during your next send window.';
  /** Decide on the open email and move to the one after it. */
  const one = (decision: Decision, said: string) => {
    if (busy || !open) return;
    setOpen((items[at + 1] ?? items[at - 1])?.id ?? '');
    void decide({ ids: [open.id], decision }, said);
  };
  const approve = () => one('approve', done);
  const hold = () => one('hold', 'pulled back to drafts.');
  const skip = () => one('skip', 'skipped.');
  useKeys({ a: queuedView ? undefined : approve, p: queuedView ? hold : undefined, s: skip });

  if (!page) return error ? <div className="p-3"><BackButton home="/todo" /><Notice tone="red">{error}</Notice></div> : <Loading what="drafts" />;

  const kindWord = KIND_LABEL[kind].toLowerCase();
  const canApproveAll = page.counts.reviewed >= page.counts.reviewFirst && page.counts.drafts > page.drafts.length;
  const stillToReview = Math.max(0, page.counts.reviewFirst - page.counts.reviewed);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Review drafts</h1>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-line px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
        <BackButton home="/todo" className="-ml-1" />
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
        </div>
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
                  window.confirm(`Approve all ${page.counts.drafts} remaining ${kindWord} emails? ${page.needsApproval ? 'A team lead approves them before they send' : 'They send during your send windows'}, and you can still pull them back before they go.`) &&
                  decide({ all: true, decision: 'approve' }, done)
                }
              >
                Approve all {page.counts.drafts}
              </Button>
            )}
          </div>
        )}
      </div>

      {error && <Notice tone="red">{error}</Notice>}
      {msg && <Notice tone="green">{msg}</Notice>}
      <p className="shrink-0 border-b border-line px-4 py-2 text-sm text-muted">
        {queuedView
          ? page.needsApproval
            ? 'Emails marked Needs approval wait for a team lead. Ones marked Ready to send wait for you to pick a time under Needs you. Pull any back or skip them here.'
            : 'These are approved and will send automatically. A send run may take some at any moment. Pull any back or skip them here.'
          : stillToReview > 0
            ? `Nothing is sent until you approve it. Look through and approve ${stillToReview} more ${kindWord} email${stillToReview === 1 ? '' : 's'} first, then you can approve the rest at once.`
            : 'Nothing is sent until you approve it. You have reviewed enough to approve everything that is left at once.'}
      </p>

      {page.drafts.length === 0 && (
        <div className="space-y-2 p-6">
          <p className="text-sm text-muted">{queuedView ? 'Nothing is waiting in the queue.' : 'No drafts to review.'}</p>
          {!queuedView && page.counts.queued > 0 && (
            <button onClick={() => setView('queued')} className="text-sm font-medium underline decoration-scarlet decoration-2 underline-offset-4">
              {page.counts.queued} already approved, see them
            </button>
          )}
          <Link href="/todo" className="block text-sm font-medium underline decoration-scarlet decoration-2 underline-offset-4">
            Back to outreach
          </Link>
        </div>
      )}

      {open && (
        <Mailbox
          label={queuedView ? 'Not sent yet' : 'Drafts'}
          items={items.map((d) => ({ id: d.id, title: d.org || d.name || d.to, sub: d.org ? d.name || d.to : d.to, right: d.inReview ? (d.approved ? 'Ready to send' : 'Needs approval') : (d.variant ?? '') }))}
          openId={open.id}
          onOpen={setOpen}
          side={<Facts title={open.org || open.name || open.to} items={[['Contact', open.name], ['Email', open.to], ['Notes', open.notes], ['Version', open.variant && `${open.variant}, ${open.isHtmlTemplate ? 'HTML' : 'plain text'}`]]} />}
          actions={
            <>
              {queuedView ? <KeyButton k="P" disabled={busy} onClick={hold}>Pull back</KeyButton> : <KeyButton k="A" disabled={busy} onClick={approve}>Approve</KeyButton>}
              <KeyButton k="S" disabled={busy} onClick={skip}>Skip</KeyButton>
            </>
          }
        >
          <Letter {...open} />
        </Mailbox>
      )}
    </div>
  );
}
