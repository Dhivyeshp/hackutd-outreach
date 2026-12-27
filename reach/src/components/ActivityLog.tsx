'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client-api';
import { poll } from '@/lib/poll';
import type { DeliveryState, JobHealth } from '@/lib/delivery';
import { SEND_EVERY_MIN, TRACK_EVERY_MIN } from '@/lib/scheduler';
import type { Stage } from '@/lib/stage';
import { useKind } from './KindContext';
import { MailRows, MailTabs } from './MailList';
import { Loading, Button, Notice, Person, Status, ago, linkCls, plural, tdCls, thCls, type Tone } from './ui';

type View = 'sends' | 'all' | 'waiting' | 'sent' | 'replied' | 'problems';
interface Job {
  lastRun: string | null;
  health: JobHealth;
}
interface Data {
  jobs: { send: Job; track: Job };
  counts: Record<Exclude<View, 'sends'>, number>;
  batches: { id: string; name: string; by: string; createdAt: string; approval: 'WAITING' | 'APPROVED' | 'REJECTED'; approvedBy: string | null; total: number; waiting: number; replied: number; problems: number }[];
  rows: {
    id: string; email: string; name: string; org: string; title: string; stage: Stage; notes: string; sender: string; variant: string | null; state: DeliveryState;
    sentAt: string | null; repliedAt: string | null; bouncedAt: string | null; detail: string | null; canRetry: boolean; gmailUrl: string | null;
  }[];
}

const STATE: Record<DeliveryState, { label: string; tone: Tone; means: string }> = {
  review: { label: 'Needs approval', tone: 'amber', means: 'A team lead has to approve it before it can go out.' },
  ready: { label: 'Ready to send', tone: 'green', means: 'A lead approved it. Its POC picks when it goes out.' },
  waiting: { label: 'Waiting', tone: 'amber', means: 'Queued, not sent yet.' },
  sending: { label: 'Sending', tone: 'amber', means: 'Being handed to Gmail right now.' },
  accepted: { label: 'Sent', tone: 'blue', means: 'Gmail took it and it is in your Sent folder. Too soon to rule out a bounce.' },
  delivered: { label: 'Delivered', tone: 'green', means: 'A day later, no bounce. It landed, though Gmail cannot say if it was the inbox or spam.' },
  replied: { label: 'Replied', tone: 'green', means: 'They wrote back.' },
  bounced: { label: 'Bounced', tone: 'red', means: 'Their mail server refused it. It did not arrive.' },
  failed: { label: 'Failed', tone: 'red', means: 'Gmail refused it, or the connection dropped mid-send.' },
  opted_out: { label: 'Opted out', tone: 'slate', means: 'They asked not to be emailed.' },
};
const TABS: { id: View; label: string }[] = [{ id: 'all', label: 'Sent' }, { id: 'sent', label: 'No reply' }, { id: 'replied', label: 'Replied' }, { id: 'waiting', label: 'Going out' }, { id: 'problems', label: 'Problems' }, { id: 'sends', label: 'By send' }];
const TONE: Record<Tone, string> = { green: 'text-green-800', red: 'text-red-700', amber: 'text-amber-800', blue: 'text-ink', slate: 'text-muted' };

function JobNotice({ jobs }: { jobs: Data['jobs'] }) {
  const { send, track } = jobs;
  if (send.health === 'ok' && track.health === 'ok') return null;
  return (
    <Notice tone="red">
      {send.health !== 'ok' && (
        <p>
          <strong>The scheduled sender {send.health === 'never' ? 'has never run' : `stopped running (last ran ${ago(send.lastRun)})`}.</strong> Only the first few emails of a send go out until it&apos;s fixed. Check the
          cron-job.org job that calls <code>/api/cron/send</code> every {SEND_EVERY_MIN} minutes.
        </p>
      )}
      {track.health !== 'ok' && (
        <p>
          <strong>Replies and bounces {track.health === 'never' ? 'have never been checked on schedule' : `were last checked ${ago(track.lastRun)}`}.</strong> Statuses below may be out of date. Check the job that calls{' '}
          <code>/api/cron/track</code> every {TRACK_EVERY_MIN} minutes.
        </p>
      )}
    </Notice>
  );
}

export function ActivityLog() {
  const { kind } = useKind();
  const [view, setView] = useState<View>('all');
  const [batch, setBatch] = useState('');
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/activity?${new URLSearchParams({ kind, view: view === 'sends' ? 'all' : view, batch: view === 'sends' ? '' : batch })}`));
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [kind, view, batch]);
  useEffect(() => {
    void load();
    const stop = poll(load, 10_000);
    return stop;
  }, [load]);

  async function act<T>(body: object, done: (r: T) => string) {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ tone: 'green', text: done(await api<T>('/api/activity', { body })) });
      await load();
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <div className="p-6">{msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="sent mail" />}</div>;
  const retryable = data.rows.filter((r) => r.canRetry).map((r) => r.id);
  const senders = new Set(data.rows.map((r) => r.sender)).size > 1;

  const showing = batch && data.batches.find((b) => b.id === batch)?.name;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Sent</h1>
      <MailTabs
        label="Sent mail"
        items={TABS.map((t) => ({ ...t, total: t.id === 'sends' ? undefined : data.counts[t.id] }))}
        value={view}
        onChange={(v) => { setView(v); if (v === 'sends') setBatch(''); }}
        actions={
          <Button variant="secondary" className="max-sm:hidden" disabled={busy} onClick={() => act<{ replied: number; bounced: number; optedOut: number }>({ action: 'check' }, (r) => `Checked your inbox. ${plural(r.replied, 'new reply', 'new replies')}, ${plural(r.bounced, 'new bounce')}.`)}>
            {busy ? 'Checking…' : 'Check for replies'}
          </Button>
        }
      />
      <div className="shrink-0 space-y-2 px-4 pb-3 text-sm empty:hidden md:px-6">
        <JobNotice jobs={data.jobs} />
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {showing && <p>Only {showing}. <button type="button" className={linkCls} onClick={() => setBatch('')}>Show all sends</button></p>}
        {view !== 'sends' && retryable.length > 0 && (
          <Button variant="secondary" disabled={busy} onClick={() => act<{ updated: number }>({ action: 'retry', ids: retryable }, (r) => `${plural(r.updated, 'email')} queued again.`)}>
            Retry {plural(retryable.length, 'failed email')}
          </Button>
        )}
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.id === view)?.label} className="min-h-0 flex-1 overflow-y-auto">
        {view === 'sends' ? (
          <div className="px-4 md:px-6">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line"><tr>{['Send', 'Started by', 'Approved by', 'Emails', 'Still waiting', 'Replied', 'Problems', ''].map((h, i) => <th key={i} className={thCls}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {data.batches.map((b) => (
                  <tr key={b.id}>
                    <td className={tdCls}>
                      <button type="button" className={linkCls} onClick={() => { setBatch(b.id); setView('all'); }}>{b.name}</button>
                      <span className="ml-2 text-muted">{ago(b.createdAt)}</span>
                    </td>
                    <td className={tdCls}><Person name={b.by} /></td>
                    <td className={tdCls}>{b.approval === 'WAITING' ? <Status tone="amber">Not yet</Status> : b.approvedBy && <Person name={b.approvedBy} />}</td>
                    <td className={`${tdCls} tabular-nums`}>{b.total}</td>
                    <td className={`${tdCls} tabular-nums`}>{b.waiting}</td>
                    <td className={`${tdCls} tabular-nums`}>{b.replied}</td>
                    <td className={`${tdCls} tabular-nums ${b.problems ? 'font-semibold text-red-700' : ''}`}>{b.problems}</td>
                    <td className={`${tdCls} text-right`}>
                      {b.waiting > 0 && (
                        <button type="button" disabled={busy} className="text-red-700 underline underline-offset-2" onClick={() => act<{ updated: number }>({ action: 'cancel', batchId: b.id }, (r) => `Cancelled ${plural(r.updated, 'unsent email')}.`)}>
                          Cancel unsent
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            {!data.batches.length && <p className="py-6 text-sm text-muted">Nothing sent yet. Press New email to start.</p>}
          </div>
        ) : (
          <>
            <MailRows
              key={view + batch}
              rows={data.rows.map((r) => ({
                id: r.id,
                who: r.org || r.name || r.email,
                about: { org: r.org, name: r.name, email: r.email, title: r.title, stage: r.stage, notes: r.notes, poc: r.sender },
                unread: r.state === 'replied',
                what: (
                  <>
                    <span title={STATE[r.state].means} className={`${TONE[STATE[r.state].tone]}`}>{STATE[r.state].label}</span>
                    <span className="ml-3 font-normal text-muted">
                      {r.detail ?? (r.state === 'waiting' ? 'goes out on the next run' : r.state === 'replied' && r.repliedAt ? ago(r.repliedAt) : r.email)}
                      {senders && r.sender && <span className="xl:hidden">, from {r.sender}</span>}
                      {r.variant && `, version ${r.variant}`}
                    </span>
                  </>
                ),
                when: r.sentAt ? ago(r.sentAt) : '',
              }))}
            />
            {!data.rows.length && <p className="px-4 py-6 text-sm text-muted md:px-6">{view === 'problems' ? 'No bounces or failures.' : 'Nothing here yet. Press New email to start.'}</p>}
            {data.rows.length === 200 && <p className="px-4 py-3 text-sm text-muted md:px-6">Showing the latest 200.</p>}
          </>
        )}
      </div>
    </div>
  );
}
