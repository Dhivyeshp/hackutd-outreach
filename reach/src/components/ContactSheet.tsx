'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { KIND_ADJ, KIND_LABEL } from '@/lib/kind';
import { STAGE_LABEL, STAGES, type Stage } from '@/lib/stage';
import { useKind } from './KindContext';
import { SendDialog } from './SendDialog';
import { PageTitle } from './Shell';
import { Button, Notice, Status, inputCls, linkCls, plural, type Tone } from './ui';

interface Row {
  id: string;
  email: string;
  name: string;
  company: string;
  uni: string;
  department: string;
  status: string;
  stage: Stage;
  notes: string;
  pocName: string;
  lastFollowUp: string;
  nextFollowUp: string;
  sentAt: string | null;
  assignedToId: string | null;
  errorNote: string | null;
}
interface Data {
  rows: Row[];
  total: number;
  pageSize: number;
  isAdmin: boolean;
  stages: Partial<Record<Stage, number>>;
  people: { id: string; name: string; gmailConnected: boolean }[];
}
type Edit = Partial<Pick<Row, 'stage' | 'name' | 'notes' | 'lastFollowUp' | 'nextFollowUp' | 'assignedToId'>>;

/** Same idea as the coloured dropdowns in the Google Sheet. */
const STAGE_FILL: Record<Stage, string> = {
  NEW: '',
  REACHED_OUT: 'bg-sky-100',
  INTERESTED: 'bg-amber-100',
  CONFIRMED: 'bg-emerald-200',
  GHOSTED: 'bg-zinc-200',
  REJECTED: 'bg-red-100',
};
const EMAIL_STATE: Record<string, { label: string; tone: Tone }> = {
  QUEUED: { label: 'Waiting to send', tone: 'amber' },
  SENDING: { label: 'Sending', tone: 'amber' },
  SENT: { label: 'Sent', tone: 'blue' },
  REPLIED: { label: 'Replied', tone: 'green' },
  BOUNCED: { label: 'Bounced', tone: 'red' },
  ERROR: { label: 'Failed', tone: 'red' },
  OPTED_OUT: { label: 'Opted out', tone: 'slate' },
  INVALID: { label: 'Bad address', tone: 'red' },
  SKIPPED: { label: 'Skipped', tone: 'slate' },
};
const EDITABLE = new Set(['PENDING', 'QUEUED']);
const PICKS = [10, 25, 50, 100];

export function ContactSheet() {
  const { kind } = useKind();
  const [data, setData] = useState<Data | null>(null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [stage, setStage] = useState<Stage | ''>('');
  const [owner, setOwner] = useState('');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [count, setCount] = useState('50');
  const [msg, setMsg] = useState<{ tone: 'green' | 'red' | 'amber'; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  // Only the newest request may fill the table, or a slow earlier search could overwrite it.
  const latest = useRef(0);

  const filters = useCallback(() => new URLSearchParams({ kind, q, stage, owner }), [kind, q, stage, owner]);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    const params = filters();
    params.set('page', String(page));
    try {
      const d = await api<Data>(`/api/contacts?${params}`);
      if (mine === latest.current) setData(d);
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [filters, page]);

  useEffect(() => void load(), [load]);
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);
  async function save(ids: string[], edit: Edit) {
    setMsg(null);
    try {
      const r = await api<{ updated: number }>('/api/contacts', { method: 'PATCH', body: { ids, ...edit } });
      if (r.updated < ids.length) setMsg({ tone: 'amber', text: `${r.updated} of ${ids.length} changed. The rest were already emailed.` });
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
    await load();
  }

  async function pick() {
    const n = Math.min(500, Math.max(1, Number(count) || 50));
    const params = filters();
    params.set('pick', String(n));
    try {
      const r = await api<{ ids: string[]; available: number }>(`/api/contacts?${params}`);
      setPicked(new Set(r.ids));
      setMsg(
        r.ids.length
          ? r.ids.length < n
            ? { tone: 'amber', text: `Only ${r.ids.length} here are ready to email. The others were contacted before, or their POC hasn't connected Gmail.` }
            : null
          : { tone: 'amber', text: "Nobody here is ready to email. They were all contacted before, or their POC hasn't connected Gmail." },
      );
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }

  if (!data) return msg ? <Notice tone="red">{msg.text}</Notice> : <p className="text-muted">Loading contacts…</p>;
  const { rows, people, isAdmin } = data;
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    setPicked(next);
  };
  const pages = Math.ceil(data.total / data.pageSize);
  const sponsor = kind === 'SPONSOR';
  const grandTotal = Object.values(data.stages).reduce((a, n) => a + n, 0);
  const cell = (r: Row, field: 'name' | 'notes' | 'lastFollowUp' | 'nextFollowUp', label: string) => (
    <input
      key={`${r.id}-${r[field]}`}
      className="cell"
      aria-label={`${label} for ${r.email}`}
      title={r[field]}
      defaultValue={r[field]}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      onBlur={(e) => e.target.value.trim() !== r[field] && save([r.id], { [field]: e.target.value.trim() })}
    />
  );

  return (
    <div>
      <PageTitle
        actions={
          isAdmin && (
            <Link href="/admin/import" className="inline-flex h-9 items-center rounded border border-line px-3.5 text-sm font-medium hover:bg-wash">
              Import from Google Sheets
            </Link>
          )
        }
      >
        {KIND_ADJ[kind]} contacts
      </PageTitle>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input className={`${inputCls} max-w-64`} type="search" placeholder={sponsor ? 'Search company, email, notes' : 'Search name, university, notes'} aria-label="Search contacts" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={`${inputCls} !w-auto`} aria-label="Status" value={stage} onChange={(e) => { setStage(e.target.value as Stage | ''); setPage(0); }}>
          <option value="">Any status ({grandTotal.toLocaleString()})</option>
          {STAGES.map((s) => (
            <option key={s} value={s}>
              {STAGE_LABEL[s]} ({(data.stages[s] ?? 0).toLocaleString()})
            </option>
          ))}
        </select>
        {isAdmin && (
          <select className={`${inputCls} !w-auto`} aria-label="POC" value={owner} onChange={(e) => { setOwner(e.target.value); setPage(0); }}>
            <option value="">Any POC</option>
            <option value="none">No POC</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
        <form className="ml-auto flex items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); void pick(); }}>
          <label htmlFor="pick">Pick</label>
          <input id="pick" list="pick-sizes" inputMode="numeric" className={`${inputCls} !w-20`} value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} />
          <datalist id="pick-sizes">{PICKS.map((n) => <option key={n} value={n} />)}</datalist>
          <span>not contacted yet</span>
          <Button type="submit" variant="secondary">Select</Button>
        </form>
      </div>

      {msg && <div className="mb-3"><Notice tone={msg.tone}>{msg.text}</Notice></div>}

      {picked.size > 0 && (
        <div className="sticky top-0 z-20 mb-3 flex flex-wrap items-center gap-3 rounded bg-ink px-3.5 py-2 text-sm text-white">
          <span className="font-semibold tabular-nums">{picked.size} selected</span>
          <Button className="!bg-white !text-ink hover:!bg-wash" onClick={() => setSending(true)}>
            Email {picked.size === 1 ? 'this contact' : `these ${picked.size}`}
          </Button>
          {isAdmin && (
            <select className="h-9 rounded border border-white/30 bg-ink px-2" aria-label="Give selected to" value="" onChange={(e) => save([...picked], { assignedToId: e.target.value === 'none' ? null : e.target.value })}>
              <option value="" disabled>Change POC to…</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="none">No POC</option>
            </select>
          )}
          <button type="button" className="ml-auto underline underline-offset-2" onClick={() => setPicked(new Set())}>
            Clear
          </button>
        </div>
      )}

      <div className="overflow-x-auto border-l border-t border-line">
        <table className="sheet w-full min-w-[1180px] table-fixed border-separate border-spacing-0 text-sm">
          <colgroup>
            <col className="w-9" /><col className="w-44" /><col className="w-36" /><col className="w-60" /><col className="w-40" /><col className="w-36" /><col className="w-36" /><col className="w-28" /><col className="w-28" /><col />
          </colgroup>
          <thead className="bg-wash text-left text-xs">
            <tr className="h-8">
              <th className="text-center">
                <input type="checkbox" aria-label="Select this page" checked={allOnPage} onChange={(e) => toggle(rows.map((r) => r.id), e.target.checked)} />
              </th>
              {[sponsor ? 'Company' : 'University', 'Contact', 'Email', 'POC', 'Status', 'Email sent?', 'Last follow-up', 'Next follow-up', 'Notes'].map((h) => (
                <th key={h} className="px-2 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const mail = EMAIL_STATE[r.status];
              return (
                <tr key={r.id} className={picked.has(r.id) ? 'bg-emerald-50' : 'hover:bg-wash/60'}>
                  <td className="text-center">
                    <input type="checkbox" aria-label={`Select ${r.email}`} checked={picked.has(r.id)} onChange={(e) => toggle([r.id], e.target.checked)} />
                  </td>
                  <td className="truncate px-2 font-medium" title={sponsor ? r.company : r.uni}>{sponsor ? r.company : r.uni}</td>
                  <td>{cell(r, 'name', 'Contact name')}</td>
                  <td className="truncate px-2" title={r.email}>{r.email}</td>
                  <td>
                    {isAdmin && EDITABLE.has(r.status) ? (
                      <select className="cell" aria-label={`POC for ${r.email}`} value={r.assignedToId ?? ''} onChange={(e) => save([r.id], { assignedToId: e.target.value || null })}>
                        <option value="">{r.pocName ? `${r.pocName} (not on SPARK)` : 'No POC'}</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    ) : (
                      <span className="block truncate px-2">{people.find((p) => p.id === r.assignedToId)?.name ?? (r.pocName || 'No POC')}</span>
                    )}
                  </td>
                  <td className={STAGE_FILL[r.stage]}>
                    <select className="cell" aria-label={`Status for ${r.email}`} value={r.stage} onChange={(e) => save([r.id], { stage: e.target.value as Stage })}>
                      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                    </select>
                  </td>
                  <td className="px-2" title={r.errorNote ?? undefined}>{mail && <Status tone={mail.tone}>{mail.label}</Status>}</td>
                  <td>{cell(r, 'lastFollowUp', 'Last follow-up')}</td>
                  <td>{cell(r, 'nextFollowUp', 'Next follow-up')}</td>
                  <td>{cell(r, 'notes', 'Notes')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && (
          <p className="border-b border-r border-line p-6 text-sm text-muted">
            {grandTotal || q || owner ? 'No contacts match these filters.' : isAdmin ? <>No {KIND_LABEL[kind].toLowerCase()} yet. <Link className={linkCls} href="/admin/import">Paste your Google Sheet</Link> to get started.</> : 'No contacts assigned to you yet. An admin can assign some.'}
          </p>
        )}
      </div>

      <div className="mt-3 flex items-center gap-3 text-sm text-muted">
        <span>{plural(data.total, 'contact')}</span>
        {pages > 1 && (
          <span className="ml-auto flex items-center gap-2">
            <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
            Page {page + 1} of {pages}
            <Button variant="secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </span>
        )}
      </div>

      {sending && (
        <SendDialog
          ids={[...picked]}
          onClose={() => setSending(false)}
          onSent={() => {
            setPicked(new Set());
            void load();
          }}
        />
      )}
    </div>
  );
}
