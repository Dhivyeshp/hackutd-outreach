'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client-api';
import type { DeliveryState, JobHealth } from '@/lib/delivery';
import { useKind } from './KindContext';
import { PageTitle } from './Shell';
import { Loading, Button, Notice, Person, Section, Status, Tabs, ago, linkCls, plural, tdCls, thCls, type Tone } from './ui';

type View = 'all' | 'waiting' | 'sent' | 'replied' | 'problems';
interface Job {
  lastRun: string | null;
  health: JobHealth;
}
interface Data {
  jobs: { send: Job; track: Job };
  counts: Record<View, number>;
  batches: { id: string; name: string; by: string; createdAt: string; approval: 'WAITING' | 'APPROVED' | 'REJECTED'; approvedBy: string | null; total: number; waiting: number; replied: number; problems: number }[];
  rows: {
    id: string; email: string; name: string; org: string; sender: string; variant: string | null; state: DeliveryState;
    sentAt: string | null; repliedAt: string | null; bouncedAt: string | null; detail: string | null; canRetry: boolean; gmailUrl: string | null;
  }[];
}

const STATE: Record<DeliveryState, { label: string; tone: Tone; means: string }> = {
  review: { label: 'Needs approval', tone: 'amber', means: 'The team lead has to approve it before it can go out.' },
  waiting: { label: 'Waiting', tone: 'amber', means: 'Queued, not sent yet.' },
  sending: { label: 'Sending', tone: 'amber', means: 'Being handed to Gmail right now.' },
  accepted: { label: 'Sent', tone: 'blue', means: 'Gmail took it and it is in your Sent folder. Too soon to rule out a bounce.' },
  delivered: { label: 'Delivered', tone: 'green', means: 'A day later, no bounce. It landed, though Gmail cannot say if it was the inbox or spam.' },
  replied: { label: 'Replied', tone: 'green', means: 'They wrote back.' },
  bounced: { label: 'Bounced', tone: 'red', means: 'Their mail server refused it. It did not arrive.' },
  failed: { label: 'Failed', tone: 'red', means: 'Gmail refused it, or the connection dropped mid-send.' },
  opted_out: { label: 'Opted out', tone: 'slate', means: 'They asked not to be emailed.' },
};
const VIEW_LABEL: Record<View, string> = { all: 'Everything', waiting: 'Waiting', sent: 'Sent, no reply', replied: 'Replied', problems: 'Problems' };

function JobNotice({ jobs }: { jobs: Data['jobs'] }) {
  const { send, track } = jobs;
  if (send.health === 'ok' && track.health === 'ok') return null;
  return (
    <Notice tone="red">
      {send.health !== 'ok' && (
        <p>
          <strong>The scheduled sender {send.health === 'never' ? 'has never run' : `stopped running (last ran ${ago(send.lastRun)})`}.</strong> Only the first few emails of a send go out until it&apos;s fixed. Check the
          cron-job.org job that calls <code>/api/cron/send</code> every 5 minutes.
        </p>
      )}
      {track.health !== 'ok' && (
        <p>
          <strong>Replies and bounces {track.health === 'never' ? 'have never been checked on schedule' : `were last checked ${ago(track.lastRun)}`}.</strong> Statuses below may be out of date. Check the job that calls{' '}
          <code>/api/cron/track</code> every 30 minutes.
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
      setData(await api<Data>(`/api/activity?${new URLSearchParams({ kind, view, batch })}`));
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [kind, view, batch]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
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

  if (!data) return msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="sent mail" />;
  const retryable = data.rows.filter((r) => r.canRetry).map((r) => r.id);
  const present = [...new Set(data.rows.map((r) => r.state))];

  return (
    <div className="space-y-7">
      <div>
        <PageTitle
          actions={
            <Button variant="secondary" disabled={busy} onClick={() => act<{ replied: number; bounced: number; optedOut: number }>({ action: 'check' }, (r) => `Checked your inbox. ${plural(r.replied, 'new reply', 'new replies')}, ${plural(r.bounced, 'new bounce')}.`)}>
              {busy ? 'Checking…' : 'Check my inbox now'}
            </Button>
          }
        >
          Sent mail
        </PageTitle>
        <div className="space-y-3">
          <JobNotice jobs={data.jobs} />
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        </div>
      </div>

      {data.batches.length > 0 && (
        <Section title="Sends">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line"><tr>{['Send', 'Started by', 'Approved by', 'Emails', 'Still waiting', 'Replied', 'Problems', ''].map((h, i) => <th key={i} className={thCls}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {data.batches.map((b) => (
                  <tr key={b.id} className={batch === b.id ? 'bg-wash' : ''}>
                    <td className={tdCls}>
                      <button type="button" className={linkCls} onClick={() => setBatch(batch === b.id ? '' : b.id)}>{b.name}</button>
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
        </Section>
      )}

      <div className="space-y-3">
        <Tabs label="Show" value={view} onChange={setView} items={(Object.keys(VIEW_LABEL) as View[]).map((v) => ({ value: v, label: VIEW_LABEL[v], count: data.counts[v] }))} />
        {batch && (
          <p className="text-sm">
            Showing only {data.batches.find((b) => b.id === batch)?.name}. <button type="button" className={linkCls} onClick={() => setBatch('')}>Show all sends</button>
          </p>
        )}
        {retryable.length > 0 && (
          <Button variant="secondary" disabled={busy} onClick={() => act<{ updated: number }>({ action: 'retry', ids: retryable }, (r) => `${plural(r.updated, 'email')} queued again.`)}>
            Retry {plural(retryable.length, 'failed email')}
          </Button>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line"><tr>{['State', 'To', 'From', 'Sent', 'Details', ''].map((h, i) => <th key={i} className={thCls}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td className={tdCls}><Status tone={STATE[r.state].tone}>{STATE[r.state].label}</Status></td>
                  <td className={tdCls}>
                    <div className="font-medium">{r.org || r.name || r.email}</div>
                    <div className="text-muted">{r.email}</div>
                  </td>
                  <td className={tdCls}><Person name={r.sender} />{r.variant && <span className="ml-1.5 text-muted">version {r.variant}</span>}</td>
                  <td className={`${tdCls} whitespace-nowrap`} title={r.sentAt ? new Date(r.sentAt).toLocaleString() : undefined}>{r.sentAt ? ago(r.sentAt) : ''}</td>
                  <td className={`${tdCls} max-w-md text-muted`}>
                    {r.detail ?? (r.state === 'waiting' ? 'goes out on the next run' : r.state === 'replied' && r.repliedAt ? `replied ${ago(r.repliedAt)}` : '')}
                  </td>
                  <td className={`${tdCls} whitespace-nowrap text-right`}>{r.gmailUrl && <a className={linkCls} href={r.gmailUrl} target="_blank" rel="noreferrer">Open in Gmail</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.rows.length && <p className="py-6 text-sm text-muted">{view === 'problems' ? 'No bounces or failures.' : 'Nothing here yet. Pick contacts and send to them from the Contacts page.'}</p>}
          {data.rows.length === 200 && <p className="py-3 text-sm text-muted">Showing the latest 200.</p>}
        </div>
        {present.length > 0 && (
          <dl className="grid gap-x-6 gap-y-1 border-t border-line pt-3 text-xs text-muted sm:grid-cols-[auto_1fr]">
            {present.map((s) => (
              <div key={s} className="contents">
                <dt className="font-semibold text-ink">{STATE[s].label}</dt>
                <dd>{STATE[s].means}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}
