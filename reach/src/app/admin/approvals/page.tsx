'use client';

import { useCallback, useEffect, useState } from 'react';
import { EmailPreview } from '@/components/EmailPreview';
import { announceWaiting, useKind } from '@/components/KindContext';
import { PageTitle } from '@/components/Shell';
import { Button, Loading, Notice, Person, Section, Status, Tabs, ago, inputCls, plural, tdCls, thCls } from '@/components/ui';
import { api } from '@/lib/client-api';
import { KINDS, TEAM, type Kind } from '@/lib/kind';
import { STAGE_LABEL, type Stage } from '@/lib/stage';

interface Preview { variant: 'A' | 'B' | null; to: string; from: string; subject: string; text: string; html: string; isHtmlTemplate: boolean }
interface Request {
  id: string; name: string; by: string; createdAt: string;
  contacts: { id: string; org: string; name: string; email: string; notes: string; stage: Stage }[];
  previews: Preview[];
}
interface Person_ {
  id: string; name: string; gmailConnected: boolean; assigned: number; notContacted: number; inReview: number;
  reachedOut: number; quiet: number; interested: number; confirmed: number; rejected: number; lastSent: string | null;
}
interface Data {
  waiting: Record<Kind, number>;
  needsApproval: boolean;
  requests: Request[];
  decided: { id: string; name: string; by: string; decidedBy: string; decidedAt: string; asked: number; approved: number; note: string }[];
  people: Person_[];
}

/** One POC's request: untick anyone who should not get it, then approve the rest or send it all back. */
function Ask({ r, busy, onDecide }: { r: Request; busy: boolean; onDecide: (approve: string[], leaveOut: string[], note: string) => void }) {
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState('');
  const [version, setVersion] = useState<'A' | 'B'>('A');
  const all = r.contacts.map((c) => c.id);
  const going = all.filter((id) => !out.has(id));
  const preview = r.previews.find((p) => p.variant === version) ?? r.previews[0];
  const toggle = (id: string) => {
    const next = new Set(out);
    if (!next.delete(id)) next.add(id);
    setOut(next);
  };
  return (
    <article aria-label={`${r.by}: ${r.name}`} className="border-t-2 border-ink pt-3">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 text-sm">
        <h3 className="text-base font-bold">{r.by} wants to email {plural(r.contacts.length, 'contact')}</h3>
        <span className="text-muted">{r.name}, asked {ago(r.createdAt)}</span>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-h-[460px] self-start overflow-auto border border-line">
          <table className="w-full text-sm">
            <tbody className="divide-y divide-line">
              {r.contacts.map((c) => (
                <tr key={c.id} className={out.has(c.id) ? 'text-muted line-through' : ''}>
                  <td className="w-9 py-1.5 pl-3 align-top"><input type="checkbox" aria-label={`Email ${c.email}`} checked={!out.has(c.id)} onChange={() => toggle(c.id)} /></td>
                  <td className="py-1.5 pr-3 align-top font-medium">{c.org || c.name}</td>
                  <td className="py-1.5 pr-3 align-top">{c.email}</td>
                  <td className="py-1.5 pr-3 align-top text-muted">{[c.stage === 'NEW' ? '' : `Already ${STAGE_LABEL[c.stage].toLowerCase()}`, c.notes].filter(Boolean).join('. ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {preview && (
          <div className="min-w-0 space-y-3">
            {r.previews.length > 1 && <Tabs label="Version" value={version} onChange={setVersion} items={[{ value: 'A', label: 'Version A' }, { value: 'B', label: 'Version B' }]} />}
            <div className="text-sm">
              <div className="text-muted">From {preview.from} to {preview.to}</div>
              <div className="font-semibold">{preview.subject}</div>
            </div>
            <EmailPreview html={preview.html} text={preview.text} isHtmlTemplate={preview.isHtmlTemplate} height={360} />
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input className={`${inputCls} !w-80 max-w-full`} aria-label={`Note to ${r.by}`} placeholder={`Note to ${r.by} (optional)`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button disabled={busy || !going.length} onClick={() => onDecide(going, [...out], note)}>Approve {going.length === all.length ? `all ${all.length}` : `${going.length} of ${all.length}`}</Button>
        <Button variant="danger" disabled={busy} onClick={() => onDecide([], all, note)}>Send it all back</Button>
      </div>
    </article>
  );
}

export default function ApprovalsPage() {
  const { kind, setKind } = useKind();
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(`/api/admin/approvals?kind=${kind}`);
      setData(d);
      announceWaiting(d.waiting);
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [kind]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load]);

  async function decide(r: Request, approve: string[], leaveOut: string[], note: string) {
    setBusy(true);
    setMsg(null);
    try {
      const d = await api<{ sent: number; back: number }>('/api/admin/approvals', { body: { batchId: r.id, approve, leaveOut, note } });
      const back = d.back ? `${plural(d.back, 'email')} went back to ${r.by}.` : '';
      setMsg({ tone: 'green', text: d.sent ? `Approved. ${plural(d.sent, 'email')} will go out from ${r.by}'s inbox. ${back}` : back });
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (!data) return msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="approvals" />;
  const other = KINDS.find((k) => k !== kind)!;
  const total = (f: (p: Person_) => number) => data.people.reduce((a, p) => a + f(p), 0);
  const COLS: [string, (p: Person_) => number][] = [
    ['Assigned', (p) => p.assigned],
    ['Not contacted', (p) => p.notContacted],
    ['Needs approval', (p) => p.inReview],
    ['Reached out', (p) => p.reachedOut],
    ['Quiet 7+ days', (p) => p.quiet],
    ['Interested', (p) => p.interested],
    ['Confirmed', (p) => p.confirmed],
    ['Rejected', (p) => p.rejected],
  ];

  return (
    <div className="space-y-12">
      <div>
        <PageTitle>{TEAM[kind].name} approvals</PageTitle>
        <div className="space-y-3">
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          {!data.needsApproval && <Notice>Approval is off for this template, so POCs&apos; emails go out without anyone checking. Turn it on under Sending rules on the Template page.</Notice>}
          {data.waiting[other] > 0 && (
            <p className="text-sm">
              {TEAM[other].name} has {plural(data.waiting[other], 'request')} waiting too. <button type="button" className="font-medium underline underline-offset-4" onClick={() => setKind(other)}>Go to {TEAM[other].name}</button>
            </p>
          )}
          {!data.requests.length && <p className="text-sm text-muted">Nothing is waiting for you.</p>}
        </div>
        <div className="mt-6 space-y-10 empty:hidden">
          {data.requests.map((r) => <Ask key={r.id} r={r} busy={busy} onDecide={(a, l, n) => decide(r, a, l, n)} />)}
        </div>
      </div>

      <Section title="Where everyone stands">
        <div className="overflow-x-auto">
          <table className="w-full border border-line text-sm tabular-nums [&_td]:border-line [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3">
            <thead className="border-b border-line bg-wash">
              <tr><th className={thCls}>POC</th>{COLS.map(([h]) => <th key={h} className={`${thCls} !text-right`}>{h}</th>)}<th className={thCls}>Last email</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.people.map((p) => (
                <tr key={p.id}>
                  <td><Person name={p.name} />{!p.gmailConnected && <span className="ml-2"><Status tone="red">No Gmail yet</Status></span>}</td>
                  {COLS.map(([h, f]) => <td key={h} className={`text-right ${f(p) ? '' : 'text-zinc-400'}`}>{f(p)}</td>)}
                  <td className="whitespace-nowrap">{p.lastSent ? ago(p.lastSent) : 'none yet'}</td>
                </tr>
              ))}
            </tbody>
            {data.people.length > 1 && (
              <tfoot className="border-t border-line font-semibold"><tr><td>Everyone</td>{COLS.map(([h, f]) => <td key={h} className="text-right">{total(f)}</td>)}<td /></tr></tfoot>
            )}
          </table>
          {!data.people.length && <p className="text-sm text-muted">Nobody has contacts yet. Import the sheet from the Contacts page.</p>}
        </div>
      </Section>

      {data.decided.length > 0 && (
        <Section title="Decided lately">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line"><tr>{['POC', 'Send', 'Approved', 'By', 'Note'].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {data.decided.map((d) => (
                  <tr key={d.id}>
                    <td className={tdCls}><Person name={d.by} /></td>
                    <td className={tdCls}>{d.name}</td>
                    <td className={`${tdCls} tabular-nums`}>{d.approved} of {d.asked}</td>
                    <td className={`${tdCls} whitespace-nowrap`}>{d.decidedBy}, {ago(d.decidedAt)}</td>
                    <td className={tdCls}>{d.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </div>
  );
}
