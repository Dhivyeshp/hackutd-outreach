'use client';

import { useCallback, useEffect, useState } from 'react';
import { AbResults, type AbData } from '@/components/AbResults';
import { useKind } from '@/components/KindContext';
import { ResumeBox } from '@/components/ResumeBox';
import { PageTitle } from '@/components/Shell';
import { Loading, Button, Figures, Notice, Person, Section, Status, ago, tdCls, thCls } from '@/components/ui';
import { api } from '@/lib/client-api';
import { poll } from '@/lib/poll';
import { isAuto, KIND_ADJ, TEAM } from '@/lib/kind';

interface OrgStats {
  assigned: number;
  pending: number;
  review: number;
  queued: number;
  sent: number;
  replied: number;
  bounced: number;
  sentLast24h: number;
  bounceRate: number;
}
interface Data {
  isAdmin: boolean;
  organizers: { id: string; name: string; email: string; paused: boolean; pausedReason: string | null; gmailConnected: boolean; stats: OrgStats }[];
  quota: { used: number; pauseAt: number };
  global: { paused: boolean; reason: string };
  teamPaused: boolean;
  alerts: { id: string; createdAt: string; level: string; message: string }[];
  unassigned: number;
  ab: AbData | null;
}
const share = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : '');

export default function ResultsPage() {
  const { kind } = useKind();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [resuming, setResuming] = useState<'all' | 'team' | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/admin/stats?kind=${kind}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [kind]);
  useEffect(() => {
    void load();
    const stop = poll(load, 20_000);
    return stop;
  }, [load]);

  async function act(action: 'pause_all' | 'pause_team' | 'resolve_alerts') {
    try {
      await api('/api/admin/stats', { body: { action, kind } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!data) return error ? <Notice tone="red">{error}</Notice> : <Loading what="results" />;
  const sum = (f: (s: OrgStats) => number) => data.organizers.reduce((a, o) => a + f(o.stats), 0);
  const sent = sum((s) => s.sent);
  const bounced = sum((s) => s.bounced);
  const replied = sum((s) => s.replied);

  const team = TEAM[kind].name;
  /** Logistics sends everything by hand, so it has nothing to turn on or off, or to test. */
  const auto = isAuto(kind);

  return (
    <div className="space-y-12">
      {resuming && (
        <ResumeBox
          title={resuming === 'all' ? 'Turn on automatic emails for everyone?' : `Turn on ${team}'s automatic emails?`}
          query={resuming === 'all' ? 'scope=all' : `scope=team&kind=${kind}`}
          onResume={async (seen) => {
            await api('/api/admin/stats', { body: { action: resuming === 'all' ? 'resume_all' : 'resume_team', kind, seen } });
            await load();
          }}
          onClose={() => setResuming(null)}
        />
      )}
      <div>
        <PageTitle
          actions={
            <>
              {auto && !data.teamPaused && <Button variant="secondary" onClick={() => window.confirm(`Turn off ${team}'s automatic emails? They wait in the queue until a lead turns them on. People can still write and reply.`) && act('pause_team')}>Turn off for {team}</Button>}
              {auto && data.isAdmin && !data.global.paused && <Button variant="danger" onClick={() => window.confirm('Turn off automatic emails for everyone, until a super admin turns them on? People can still write and reply.') && act('pause_all')}>Turn off for everyone</Button>}
            </>
          }
        >
          {KIND_ADJ[kind]} results
        </PageTitle>
        <div className="mb-6 space-y-3 empty:hidden">
          {error && <Notice tone="red">{error}</Notice>}
          {auto && data.global.paused && (
            <Notice tone="red">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>Automatic emails are off for everyone{data.global.reason && `: ${data.global.reason}`}. People can still write and reply.</span>
                {data.isAdmin ? <Button variant="secondary" onClick={() => setResuming('all')}>Turn on for everyone</Button> : 'A super admin can turn them on.'}
              </div>
            </Notice>
          )}
          {auto && data.teamPaused && (
            <Notice>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{team}&apos;s automatic emails are off. People can still write and reply.</span>
                <Button variant="secondary" onClick={() => setResuming('team')}>Turn on for {team}</Button>
              </div>
            </Notice>
          )}
          {data.alerts.length > 0 && (
            <Notice>
              <div className="flex items-start justify-between gap-4">
                <ul className="space-y-1">
                  {data.alerts.map((a) => <li key={a.id}>{a.message} <span className="opacity-70">{ago(a.createdAt)}</span></li>)}
                </ul>
                <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => act('resolve_alerts')}>Dismiss</button>
              </div>
            </Notice>
          )}
        </div>
        <Figures
          items={[
            { label: 'Sent', value: sent, hint: `${sum((s) => s.sentLast24h)} in the last 24 hours` },
            { label: 'Replied', value: replied, hint: sent - bounced > 0 ? `${share(replied, sent - bounced)} of delivered` : undefined },
            { label: 'Bounced', value: bounced, hint: sent ? `${share(bounced, sent)} of sent` : undefined },
            { label: 'Needs approval', value: sum((s) => s.review) },
            ...(auto ? [{ label: 'Waiting to send', value: sum((s) => s.queued) }] : []),
            { label: 'No POC yet', value: data.unassigned },
          ]}
        />
      </div>

      {auto && <AbResults ab={data.ab} />}

      <Section title="By POC" aside={`Gmail API use today: ${((data.quota.used / data.quota.pauseAt) * 100).toFixed(1)}% of the safety limit`}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line">
              <tr>{['POC', 'Contacts', 'Not emailed', 'Sent', 'Replied', 'Reply rate', 'Bounced', 'State'].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.organizers.map(({ stats: s, ...o }) => (
                <tr key={o.id} className="tabular-nums">
                  <td className={tdCls} title={o.email}><Person name={o.name || o.email} /></td>
                  <td className={tdCls}>{s.assigned}</td>
                  <td className={tdCls}>{s.pending}</td>
                  <td className={tdCls}>{s.sent}</td>
                  <td className={tdCls}>{s.replied}</td>
                  <td className={tdCls}>{share(s.replied, s.sent - s.bounced)}</td>
                  <td className={tdCls}>{s.bounced}</td>
                  <td className={tdCls}>
                    {!o.gmailConnected ? <Status tone="red">Gmail not connected</Status> : auto && o.paused ? <Status tone="amber">{o.pausedReason ? `Paused: ${o.pausedReason}` : 'Paused'}</Status> : s.queued ? <Status tone="green">Sending, {s.queued} to go</Status> : <Status>Ready</Status>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.organizers.length && <p className="py-4 text-sm text-muted">Nobody invited yet. Add people on the Team page.</p>}
        </div>
      </Section>
    </div>
  );
}
