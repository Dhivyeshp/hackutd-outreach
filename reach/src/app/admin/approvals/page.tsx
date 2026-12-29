'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { announceWaiting, useKind } from '@/components/KindContext';
import { Facts, KeyButton, Letter, Mailbox, useKeys } from '@/components/Mailbox';
import { Button, Loading, Notice, Person, Status, Tabs, ago, inputCls, linkCls, plural, tdCls, thCls } from '@/components/ui';
import { api } from '@/lib/client-api';
import { poll } from '@/lib/poll';
import { isAuto, TEAM, type Kind } from '@/lib/kind';
import { STAGE_LABEL, type Stage } from '@/lib/stage';

interface Email {
  variant: 'A' | 'B' | null; to: string; from: string; poc: string; subject: string; text: string; html: string; isHtmlTemplate: boolean; attachments: string[];
  contact: { name: string; title: string; department: string; industry: string; website: string; location: string; lastFollowUp: string; nextFollowUp: string };
}
interface Request {
  id: string; name: string; by: string; createdAt: string;
  contacts: { id: string; org: string; name: string; email: string; notes: string; stage: Stage }[];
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

export default function ApprovalsPage() {
  const { kind, setKind, user } = useKind();
  const [tab, setTab] = useState<'waiting' | 'people' | 'decided'>('waiting');
  const [openId, setOpen] = useState('');
  const [out, setOut] = useState<ReadonlySet<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [emails, setEmails] = useState<Record<string, Email>>({});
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
    const stop = poll(load, 20_000);
    return stop;
  }, [load]);

  const mail = (data?.requests ?? []).flatMap((r) => r.contacts.map((c) => ({ r, c })));
  const open = mail.find((m) => m.c.id === openId) ?? mail[0];
  const shownId = open?.c.id;
  // Asked for again each time it is opened, so a template edited meanwhile is never approved from an old copy.
  useEffect(() => {
    if (!shownId) return;
    let live = true;
    api<Email>(`/api/admin/approvals?kind=${kind}&email=${encodeURIComponent(shownId)}`)
      .then((e) => live && setEmails((all) => ({ ...all, [shownId]: e })))
      .catch((e: Error) => live && setMsg({ tone: 'red', text: e.message }));
    return () => {
      live = false;
    };
  }, [kind, shownId]);
  const toggle = () => {
    if (!open || tab !== 'waiting') return;
    const next = new Set(out);
    if (!next.delete(open.c.id)) next.add(open.c.id);
    setOut(next);
  };
  useKeys({ x: toggle });

  async function decide(r: Request, approve: string[], leaveOut: string[], note: string) {
    setBusy(true);
    setMsg(null);
    try {
      const d = await api<{ approved: number; back: number }>('/api/admin/approvals', { body: { batchId: r.id, approve, leaveOut, note } });
      const back = d.back ? `${plural(d.back, 'email')} went back to ${r.by}.` : '';
      setMsg({ tone: 'green', text: d.approved ? `Approved. ${isAuto(kind) ? `${r.by} can send ${plural(d.approved, 'email')} now or pick a time.` : `${r.by} can write to them now.`} ${back}` : back });
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (!data) return msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="approvals" />;
  const other = user.leads.find((k) => k !== kind && data.waiting[k] > 0);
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

  const email = open && emails[open.c.id];
  const all = open?.r.contacts.map((c) => c.id) ?? [];
  const going = all.filter((id) => !out.has(id));
  const note = open ? (notes[open.r.id] ?? '') : '';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">{TEAM[kind].name} approvals</h1>
      <div className="shrink-0 border-b border-line px-4 pt-2 [&>div]:border-0">
        <Tabs label="Approvals" value={tab} onChange={setTab} items={[{ value: 'waiting', label: 'To approve', count: mail.length }, { value: 'people', label: 'Where everyone stands' }, { value: 'decided', label: 'Decided lately' }]} />
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {!data.needsApproval && <Notice>Approval is off for this template, so POCs&apos; emails go out without anyone checking. Turn it on under {isAuto(kind) ? 'Sending rules' : 'Rules'} on the Template page.</Notice>}

      {tab === 'waiting' && (open ? (
        <Mailbox
          label="Emails to approve"
          items={mail.map(({ r, c }) => ({ id: c.id, group: { id: r.id, label: `${r.by}, ${r.name}, asked ${ago(r.createdAt)}` }, title: c.org || c.name || c.email, sub: c.org ? c.name || c.email : c.email, right: out.has(c.id) ? 'Left out' : '', off: out.has(c.id) }))}
          openId={open.c.id}
          onOpen={setOpen}
          side={
            <>
            <Facts
              title={open.c.org || open.c.name || open.c.email}
              items={[
                ['Contact', [open.c.name, email?.contact.title].filter(Boolean).join(', ')], ['Email', open.c.email], ['POC', email?.poc], ['Status', STAGE_LABEL[open.c.stage]],
                ['Department', email?.contact.department], ['Industry', email?.contact.industry], ['Location', email?.contact.location], ['Website', email?.contact.website],
                ['Last follow-up', email?.contact.lastFollowUp], ['Next follow-up', email?.contact.nextFollowUp], ['Notes', open.c.notes], ['A/B version', email?.variant],
              ]}
            />
              <Link href={`/c/${open.c.id}`} className={`${linkCls} mt-5 inline-block text-sm`}>Open team chat</Link>
            </>
          }
          actions={
            <>
              <div className="flex w-full flex-wrap items-center gap-2 border-b border-line pb-3">
                <span className="mr-1 font-bold">{open.r.by}&apos;s {plural(all.length, 'email')}</span>
                <Button disabled={busy || !going.length} onClick={() => decide(open.r, going, all.filter((id) => out.has(id)), note)}>Approve {going.length === all.length ? `all ${all.length}` : `${going.length} of ${all.length}`}</Button>
                <Button variant="danger" disabled={busy} onClick={() => decide(open.r, [], all, note)}>Send it all back</Button>
                <input className={`${inputCls} min-w-40 max-w-72 flex-1`} aria-label={`Note to ${open.r.by}`} placeholder={`Note to ${open.r.by} (optional)`} maxLength={500} value={note} onChange={(e) => setNotes({ ...notes, [open.r.id]: e.target.value })} />
              </div>
              <KeyButton k="X" onClick={toggle}>{out.has(open.c.id) ? 'Put this one back in' : 'Leave this one out'}</KeyButton>
            </>
          }
        >
          {email ? <Letter {...email} /> : <p className="text-sm text-muted">Opening the email…</p>}
        </Mailbox>
      ) : (
        <p className="p-6 text-sm">
          Nothing is waiting for you.{' '}
          {other && <button type="button" className="font-medium underline underline-offset-4" onClick={() => setKind(other)}>{TEAM[other].name} has {plural(data.waiting[other], 'request')} waiting</button>}
        </p>
      ))}

      {tab !== 'waiting' && (
      <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
      {tab === 'people' && (
      <section aria-label="Where everyone stands">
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
      </section>
      )}

      {tab === 'decided' && (data.decided.length > 0 ? (
        <section aria-label="Decided lately">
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
        </section>
      ) : <p className="text-sm">Nothing decided yet.</p>)}
      </div>
      )}
    </div>
  );
}
