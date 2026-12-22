'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client-api';
import { KIND_ADJ, type Kind } from '@/lib/kind';
import { STAGE_LABEL, type Stage } from '@/lib/stage';
import { EmailPreview } from './EmailPreview';
import { useKind } from './KindContext';
import { PageTitle } from './Shell';
import { ConnectGmailButton } from './SignInButton';
import { Button, Figures, Notice, Section, Status, ago, linkCls, plural } from './ui';

interface Data {
  user: { name: string; email: string; role: string; gmailConnected: boolean; paused: boolean; pausedReason: string | null; pausedKinds: Kind[] };
  stats: { assigned: number; pending: number; queued: number; sent: number; replied: number; bounced: number; optedOut: number; errors: number; sentLast24h: number };
  limits: { cap: number; remaining: number };
  globalPaused: string | null;
  preview: { to: string; subject: string; text: string; html: string; isHtmlTemplate: boolean } | null;
  ready: number;
  toSort: { id: string; email: string; name: string; company: string; uni: string; repliedAt: string | null; gmailThreadId: string | null }[];
}
const OUTCOMES: Stage[] = ['INTERESTED', 'CONFIRMED', 'REJECTED'];

export function OrganizerPanel() {
  const { kind } = useKind();
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/organizer/stats?kind=${kind}`));
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [kind]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ tone: 'green', text: await work() });
      await load();
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  const list = KIND_ADJ[kind].toLowerCase();
  const act = (action: 'test' | 'pause' | 'resume') =>
    run(async () => {
      const r = await api<{ sentTo?: string }>('/api/organizer/actions', { body: { action, kind } });
      return action === 'test' ? `Test sent to ${r.sentTo}. If it isn't in your inbox within a minute, check spam.` : action === 'pause' ? `Your ${list} emails are paused.` : `Your ${list} emails are running again.`;
    });
  const sort = (id: string, who: string, stage: Stage) =>
    run(async () => {
      await api('/api/contacts', { method: 'PATCH', body: { ids: [id], stage } });
      return `${who} marked ${STAGE_LABEL[stage].toLowerCase()}.`;
    });

  if (!data) return msg ? <Notice tone="red">{msg.text}</Notice> : <p className="text-muted">Loading…</p>;
  const { user, stats, limits, preview, toSort } = data;
  const kindPaused = user.pausedKinds.includes(kind);
  const ownPause = user.paused && user.pausedReason === 'manual';
  const state = user.paused ? `Paused${user.pausedReason ? `: ${user.pausedReason}` : ''}` : kindPaused ? 'Paused by you' : stats.queued ? `Sending, ${stats.queued} to go` : 'Nothing queued';

  return (
    <div className="space-y-8">
      <div>
        <PageTitle
          actions={
            user.gmailConnected && (
              <>
                {kindPaused || ownPause ? (
                  <Button variant="secondary" disabled={busy} onClick={() => act('resume')}>Resume my {list} emails</Button>
                ) : (
                  <Button variant="secondary" disabled={busy || user.paused} onClick={() => act('pause')}>Pause my {list} emails</Button>
                )}
                <Link href="/contacts" className="inline-flex h-9 items-center rounded bg-brand px-3.5 text-sm font-medium text-white hover:bg-brand-dark">Choose who to email</Link>
              </>
            )
          }
        >
          Your {list} outreach
        </PageTitle>
        <div className="space-y-3">
          {data.globalPaused !== null && <Notice tone="red">All sending is paused{data.globalPaused ? `: ${data.globalPaused}` : ''}. An admin can resume it on the Results page.</Notice>}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          {!user.gmailConnected && (
            <Notice>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>Connect Gmail so your contacts hear from you, at {user.email}. Nothing can be sent from your inbox until then.</span>
                <ConnectGmailButton />
              </div>
            </Notice>
          )}
        </div>
      </div>

      <div>
        <Figures
          items={[
            { label: 'Ready to email', value: data.ready },
            { label: 'Sent', value: stats.sent, hint: `${stats.sentLast24h} in the last 24 hours` },
            { label: 'Replied', value: stats.replied, hint: stats.sent - stats.bounced > 0 ? `${((stats.replied / (stats.sent - stats.bounced)) * 100).toFixed(1)}% of delivered` : undefined },
            { label: 'Bounced', value: stats.bounced },
            { label: 'Failed', value: stats.errors },
            { label: 'Can still send today', value: limits.remaining },
          ]}
        />
        <p className="mt-4 flex flex-wrap items-center gap-x-4 text-sm">
          <Status tone={user.paused || kindPaused ? 'amber' : stats.queued ? 'green' : 'slate'}>{state}</Status>
          <Link className={linkCls} href="/activity">See every email and whether it arrived</Link>
        </p>
      </div>

      {toSort.length > 0 && (
        <Section title={`${plural(toSort.length, 'reply', 'replies')} to sort`} aside="Say how each one went. The A/B results use it.">
          <ul className="divide-y divide-line text-sm">
            {toSort.map((c) => {
              const who = c.company || c.name || c.email;
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2">
                  <span className="font-medium">{who}</span>
                  <span className="text-muted">{c.email}{c.repliedAt && `, replied ${ago(c.repliedAt)}`}</span>
                  {c.gmailThreadId && <a className={linkCls} target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(user.email)}#all/${c.gmailThreadId}`}>Read it</a>}
                  <span className="ml-auto flex gap-2">
                    {OUTCOMES.map((s) => <Button key={s} variant="secondary" disabled={busy} onClick={() => sort(c.id, who, s)}>{STAGE_LABEL[s]}</Button>)}
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section title="Next email" aside={<Link href="/review" className={linkCls}>Review drafts one by one</Link>}>
        {preview ? (
          <div className="max-w-3xl space-y-3">
            <div className="text-sm">
              <div className="text-muted">To {preview.to}</div>
              <div className="font-semibold">{preview.subject}</div>
            </div>
            <EmailPreview html={preview.html} text={preview.text} isHtmlTemplate={preview.isHtmlTemplate} height={460} />
          </div>
        ) : (
          <p className="text-sm text-muted">Nobody left to email. An admin can assign you more contacts.</p>
        )}
        {user.gmailConnected && (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted">
            <Button variant="secondary" disabled={busy} onClick={() => act('test')}>Send a test to myself</Button>
            Emails go out between 8am and 7pm.
          </div>
        )}
      </Section>
    </div>
  );
}
