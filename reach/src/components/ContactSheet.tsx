'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '@/lib/client-api';
import { byCompany, isAuto, KIND_ADJ, KIND_LABEL, type Kind } from '@/lib/kind';
import { GROUP_LABEL, GROUPS, type Group } from '@/lib/logistics';
import { keepSheet, savedSheet } from '@/lib/open-sheet';
import { STAGE_LABEL, STAGES, type Stage } from '@/lib/stage';
import { AddVendor } from './AddVendor';
import { ContactBoard, type Card } from './ContactBoard';
import { useKind } from './KindContext';
import { SendDialog } from './SendDialog';
import { Loading, Button, Notice, linkCls, plural, type Tone } from './ui';

interface Row {
  id: string;
  email: string;
  name: string;
  company: string;
  uni: string;
  department: string;
  phone: string;
  category: string;
  quote: string;
  item: string;
  status: string;
  batch: { approval: string; sendAt: string | null } | null;
  stage: Stage;
  notes: string;
  pocName: string;
  lastFollowUp: string;
  nextFollowUp: string;
  sentAt: string | null;
  assignedToId: string | null;
  errorNote: string | null;
  _count: { comments: number };
}
interface Data {
  rows: Row[];
  total: number;
  pageSize: number;
  isLead: boolean;
  sheets: { id: string; name: string; count: number }[];
  stages: Partial<Record<Stage, number>>;
  people: { id: string; name: string; gmailConnected: boolean; onTeam: boolean }[];
}
type Edit = Partial<Pick<Row, 'stage' | 'name' | 'notes' | 'lastFollowUp' | 'nextFollowUp' | 'assignedToId' | 'category' | 'quote' | 'item'>>;

/** Whole cells take the status colour, like the dropdown column in the Google Sheet. */
const STAGE_FILL: Record<Stage, string> = {
  NEW: 'text-muted',
  REACHED_OUT: 'bg-[#e2d5ff] text-[#3b0a94]',
  INTERESTED: 'bg-[#ffe3b8] text-[#5a3500]',
  CONFIRMED: 'bg-[#bfe8c9] text-[#0f4a22]',
  GHOSTED: 'bg-[#e6e6e6] text-[#444]',
  REJECTED: 'bg-[#ffd0e0] text-[#8a0033]',
};
type View = 'sheet' | 'board';
const VIEW_KEY = 'spark.contacts';
/** Remembered in this browser. Only runs in the browser: the page waits for the saved team before it renders. */
const savedView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'sheet';
  } catch {
    return 'sheet';
  }
};

/** Up, down and Enter move between rows and Esc undoes, as in a spreadsheet. In a note, the arrows and Shift+Enter stay with the text. */
function moveInSheet(e: KeyboardEvent<HTMLElement>) {
  const el = e.target;
  const inNote = el instanceof HTMLTextAreaElement;
  if (!(inNote || el instanceof HTMLInputElement) || !el.classList.contains('cell')) return;
  if (e.key === 'Escape') {
    el.value = el.defaultValue;
    el.blur();
    return;
  }
  if (inNote && (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing)) return;
  const down = e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey);
  if (!down && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
  e.preventDefault();
  const td = el.closest('td')!;
  const row = td.parentElement as HTMLTableRowElement;
  const next = (down ? row.nextElementSibling : row.previousElementSibling) as HTMLTableRowElement | null;
  const target = next?.cells[td.cellIndex].querySelector<HTMLElement>('input, textarea');
  if (target) target.focus();
  else el.blur();
}

const EMAIL_STATE: Record<string, { label: string; tone: Tone }> = {
  IN_REVIEW: { label: 'Waiting for approval', tone: 'amber' },
  READY: { label: 'Ready to send', tone: 'green' },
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
const EDITABLE = new Set(['PENDING', 'IN_REVIEW', 'QUEUED']);
const PICKS = [10, 25, 50, 100];

export function ContactSheet() {
  const { kind } = useKind();
  const [data, setData] = useState<Data | null>(null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [stage, setStage] = useState<Stage | ''>('');
  const [owner, setOwner] = useState('');
  // Each team keeps its own open sheet. Empty means all of them.
  const [open, setOpen] = useState<Record<Kind, string>>(() => ({ FACULTY: savedSheet('FACULTY'), SPONSOR: savedSheet('SPONSOR'), LOGISTICS: savedSheet('LOGISTICS') }));
  const sheet = open[kind];
  const vendors = kind === 'LOGISTICS';
  const [group, setGroup] = useState<Group | ''>('');
  const [adding, setAdding] = useState(false);
  const [page, setPage] = useState(0);
  const [view, setView] = useState<View>(savedView);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [count, setCount] = useState('50');
  const [msg, setMsg] = useState<{ tone: 'green' | 'red' | 'amber'; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  // Only the newest request may fill the table, or a slow earlier search could overwrite it.
  const latest = useRef(0);
  /** Where a Shift-click picks from. */
  const anchor = useRef<string | null>(null);

  const filters = useCallback(() => new URLSearchParams({ kind, q, stage, owner, sheet, category: group }), [kind, q, stage, owner, sheet, group]);
  const load = useCallback(async () => {
    const mine = ++latest.current;
    const params = filters();
    if (view === 'board') params.set('board', '1');
    else params.set('page', String(page));
    try {
      const d = await api<Data>(`/api/contacts?${params}`);
      if (mine !== latest.current) return;
      setData(d);
      // Remembered from before, but it isn't one this person can open now.
      if (sheet && !d.sheets.some((s) => s.id === sheet)) setOpen((o) => ({ ...o, [kind]: '' }));
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [filters, page, view, sheet, kind]);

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

  function show(next: View, only: Stage | '' = '') {
    setView(next);
    setStage(only);
    setPage(0);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      /* storage unavailable: it just won't be remembered */
    }
  }
  function openSheet(id: string) {
    setOpen((o) => ({ ...o, [kind]: id }));
    keepSheet(kind, id);
    setPage(0);
    setPicked(new Set());
    setMsg(null);
  }
  /** The card lands right away; the reload after saving puts it back if the server said no. */
  function move(id: string, to: Stage) {
    setData((d) => {
      const from = d?.rows.find((r) => r.id === id)?.stage;
      if (!d || !from || from === to) return d;
      return {
        ...d,
        rows: d.rows.map((r) => (r.id === id ? { ...r, stage: to } : r)),
        stages: { ...d.stages, [from]: (d.stages[from] ?? 1) - 1, [to]: (d.stages[to] ?? 0) + 1 },
      };
    });
    void save([id], { stage: to });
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

  if (!data) return msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="contacts" />;
  const { rows, people, isLead } = data;
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    setPicked(next);
  };
  /** Shift picks everything between this row and the last one clicked, like in Gmail. */
  const tick = (id: string, on: boolean, range: boolean) => {
    const from = range ? rows.findIndex((r) => r.id === anchor.current) : -1;
    const to = rows.findIndex((r) => r.id === id);
    toggle(from < 0 ? [id] : rows.slice(Math.min(from, to), Math.max(from, to) + 1).map((r) => r.id), on);
    anchor.current = id;
  };
  const restage = (to: Stage) => {
    if (picked.size > 1 && !window.confirm(`Change ${picked.size} contacts to ${STAGE_LABEL[to]}?`)) return;
    void save([...picked], { stage: to });
  };
  const pages = Math.ceil(data.total / data.pageSize);
  const companies = byCompany(kind);
  /** Some vendors have no address, so they go by name. */
  const called = (r: Row) => r.email || r.company;
  const grandTotal = Object.values(data.stages).reduce((a, n) => a + n, 0);
  const cell = (r: Row, field: 'name' | 'lastFollowUp' | 'nextFollowUp' | 'item' | 'quote', label: string) => (
    <input
      key={`${r.id}-${r[field]}`}
      className="cell"
      aria-label={`${label} for ${called(r)}`}
      title={r[field]}
      defaultValue={r[field]}
      onBlur={(e) => e.target.value.trim() !== r[field] && save([r.id], { [field]: e.target.value.trim() })}
    />
  );

  /** One line at rest, then a box that grows with the note while you're in it. */
  const note = (r: Row) => (
    <textarea
      key={`${r.id}-${r.notes}`}
      className="cell note"
      rows={1}
      maxLength={2000}
      aria-label={`Notes for ${called(r)}`}
      title={r.notes}
      defaultValue={r.notes}
      onBlur={(e) => {
        e.target.scrollTop = 0;
        if (e.target.value.trim() !== r.notes) void save([r.id], { notes: e.target.value.trim() });
      }}
    />
  );

  const pocOf = (r: Pick<Card, 'assignedToId' | 'pocName'>) => people.find((p) => p.id === r.assignedToId)?.name ?? r.pocName;
  const team = people.filter((p) => p.onTeam);
  const bare = 'h-8 rounded-[3px] border border-zinc-300 bg-white px-2';

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <h1 className="sr-only">{KIND_ADJ[kind]} contacts</h1>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-zinc-300 bg-wash px-4 py-1.5">
        <div role="group" aria-label="View" className="flex gap-3">
          {(['sheet', 'board'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => show(v)} className={`py-1 ${view === v ? 'font-bold underline decoration-scarlet decoration-2 underline-offset-4' : 'text-muted hover:text-ink'}`}>
              {v === 'sheet' ? 'Sheet' : 'Board'}
            </button>
          ))}
        </div>
        <input className={`${bare} w-52`} type="search" placeholder={companies ? 'Search company, notes' : 'Search name, notes'} aria-label="Search contacts" value={search} onChange={(e) => setSearch(e.target.value)} />
        {vendors && (
          <select className={bare} aria-label="Group" value={group} onChange={(e) => { setGroup(e.target.value as Group | ''); setPage(0); }}>
            <option value="">Food, swag and in-kind</option>
            {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
          </select>
        )}
        {isLead && (
          <select className={bare} aria-label="POC" value={owner} onChange={(e) => { setOwner(e.target.value); setPage(0); }}>
            <option value="">Any POC</option>
            <option value="none">No POC</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {view === 'sheet' && (
          <select className={bare} aria-label="Status" value={stage} onChange={(e) => { setStage(e.target.value as Stage | ''); setPage(0); }}>
            <option value="">Any status ({grandTotal.toLocaleString()})</option>
            {STAGES.map((v) => <option key={v} value={v}>{STAGE_LABEL[v]} ({(data.stages[v] ?? 0).toLocaleString()})</option>)}
          </select>
        )}
        {picked.size > 0 ? (
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <button type="button" className="text-muted underline underline-offset-4 hover:text-ink" onClick={() => setPicked(new Set())}>Clear</button>
            {isLead && (
              <select className={bare} aria-label="Give selected to" value="" onChange={(e) => save([...picked], { assignedToId: e.target.value === 'none' ? null : e.target.value })}>
                <option value="" disabled>Change POC to…</option>
                {team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                <option value="none">No POC</option>
              </select>
            )}
            <select className={bare} aria-label="Change status of selected" value="" disabled={picked.size > 500} onChange={(e) => restage(e.target.value as Stage)}>
              <option value="" disabled>Change status to…</option>
              {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
            <span className="font-bold tabular-nums">{picked.size} picked</span>
            {isAuto(kind) && <Button className="!h-8" onClick={() => setSending(true)}>Email {picked.size}</Button>}
          </div>
        ) : vendors ? (
          <div className="ml-auto flex items-center gap-4">
            {isLead && <Link href="/admin/import" className="font-medium underline underline-offset-4">Import a sheet</Link>}
            <Button className="!h-8" onClick={() => setAdding(true)}>Add a vendor</Button>
          </div>
        ) : (
          <form className="ml-auto flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void pick(); }}>
            <label htmlFor="pick">Pick</label>
            <input id="pick" list="pick-sizes" inputMode="numeric" className={`${bare} w-16`} value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} />
            <datalist id="pick-sizes">{PICKS.map((n) => <option key={n} value={n} />)}</datalist>
            <span>not contacted yet</span>
            <Button type="submit" variant="secondary" className="!h-8">Pick</Button>
            {isLead && <Link href="/admin/import" className="ml-3 font-medium underline underline-offset-4">Import a sheet</Link>}
          </form>
        )}
      </div>

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      {view === 'board' ? (
        <ContactBoard cards={rows} counts={data.stages} pocName={pocOf} picked={picked} onPick={(id, on) => toggle([id], on)} onMove={move} onSeeAll={(s) => show('sheet', s)} />
      ) : (
      <div className="min-h-0 flex-1 overflow-auto">
        <table onKeyDown={moveInSheet} className={`sheet w-full ${vendors ? 'min-w-[1750px]' : 'min-w-[1430px]'} table-fixed border-separate border-spacing-0 text-[13px]`}>
          <colgroup>
            <col className="w-14" /><col className="w-40" />{vendors && <><col className="w-24" /><col className="w-32" /><col className="w-28" /></>}<col className="w-32" /><col className="w-48" /><col className="w-32" /><col className="w-32" /><col /><col className="w-32" /><col className="w-28" /><col className="w-28" />
          </colgroup>
          <thead className="text-left text-xs">
            <tr>
              <th className="num text-center">
                <input type="checkbox" aria-label="Select this page" checked={allOnPage} onChange={(e) => toggle(rows.map((r) => r.id), e.target.checked)} />
              </th>
              {[vendors ? 'Vendor' : companies ? 'Company' : 'University', ...(vendors ? ['Group', 'Meal or item', 'Quote'] : []), 'Contact', 'Email', 'POC', 'Status', 'Notes', 'Email sent?', 'Last follow-up', 'Next follow-up'].map((h, i) => (
                <th key={h} className={`px-2 font-semibold ${i === 0 ? 'who' : ''}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const mail = EMAIL_STATE[r.status === 'IN_REVIEW' && r.batch?.approval === 'APPROVED' ? 'READY' : r.status];
              const poc = pocOf(r);
              return (
                <tr key={r.id} className={picked.has(r.id) ? 'picked' : ''}>
                  <td className="num">
                    <label title="Hold Shift to pick a range" className="flex h-8 cursor-pointer select-none items-center justify-center gap-1.5">
                      <input type="checkbox" aria-label={`Select ${called(r)}`} checked={picked.has(r.id)} onChange={(e) => tick(r.id, e.target.checked, (e.nativeEvent as MouseEvent).shiftKey)} />
                      <span aria-hidden className="w-5 text-left tabular-nums">{page * data.pageSize + i + 1}</span>
                    </label>
                  </td>
                  <td className="who truncate px-2 font-semibold" title={companies ? r.company : r.uni}>
                    <Link href={`/c/${r.id}`} className="hover:underline">{(companies ? r.company : r.uni) || 'Open'}</Link>
                    {r._count.comments > 0 && <span className="ml-1.5 text-xs font-medium text-muted">{plural(r._count.comments, 'comment')}</span>}
                  </td>
                  {vendors && (
                    <>
                      <td>
                        <select className="cell" aria-label={`Group for ${called(r)}`} value={r.category} onChange={(e) => save([r.id], { category: e.target.value })}>
                          {!r.category && <option value="" disabled>Pick one</option>}
                          {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
                        </select>
                      </td>
                      <td>{cell(r, 'item', 'Meal or item')}</td>
                      <td>{cell(r, 'quote', 'Quote')}</td>
                    </>
                  )}
                  <td>{cell(r, 'name', 'Contact name')}</td>
                  <td className="truncate px-2" title={r.email || r.phone}>{r.email || r.phone || (vendors && <span className="text-muted">No email</span>)}</td>
                  <td>
                    {isLead && EDITABLE.has(r.status) ? (
                      <select className="cell" aria-label={`POC for ${called(r)}`} value={r.assignedToId ?? ''} onChange={(e) => save([r.id], { assignedToId: e.target.value || null })}>
                        <option value="">{r.pocName ? `${r.pocName} (not on this team)` : 'No POC'}</option>
                        {people.filter((p) => p.onTeam || p.id === r.assignedToId).map((p) => <option key={p.id} value={p.id}>{p.onTeam ? p.name : `${p.name} (not on this team)`}</option>)}
                      </select>
                    ) : (
                      <span className="block truncate px-2">{poc || 'No POC'}</span>
                    )}
                  </td>
                  <td className={STAGE_FILL[r.stage]}>
                    <select className="cell" aria-label={`Status for ${called(r)}`} value={r.stage} onChange={(e) => save([r.id], { stage: e.target.value as Stage })}>
                      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                    </select>
                  </td>
                  <td className="relative">{note(r)}</td>
                  <td className={`truncate px-2 ${mail?.tone === 'red' ? 'font-semibold text-red-700' : ''}`} title={r.errorNote ?? undefined}>{mail?.label}</td>
                  <td>{cell(r, 'lastFollowUp', 'Last follow-up')}</td>
                  <td>{cell(r, 'nextFollowUp', 'Next follow-up')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && (
          <p className="p-6 text-muted">
            {grandTotal || q || owner || sheet || group ? 'No contacts match these filters.' : isLead ? <>No {KIND_LABEL[kind].toLowerCase()} yet. <Link className={linkCls} href="/admin/import">Paste your Google Sheet</Link> to get started{vendors ? ', or add one by hand' : ''}.</> : vendors ? 'No vendors yet. Add one, or ask a team lead to give you some.' : 'No contacts assigned to you yet. A team lead can assign some.'}
          </p>
        )}
      </div>
      )}

      {(view === 'sheet' || data.sheets.length > 0) && (
        <div className="flex shrink-0 items-stretch gap-4 border-t border-zinc-300 bg-wash pr-4 text-[13px] text-muted">
          {data.sheets.length > 0 && (
            <div role="group" aria-label="Sheets" className="flex min-w-0 overflow-x-auto">
              {[{ id: '', name: 'All sheets', count: 0 }, ...data.sheets].map((s) => (
                <button key={s.id} type="button" aria-pressed={sheet === s.id} title={s.name} onClick={() => openSheet(s.id)} className={`flex shrink-0 items-center gap-1.5 border-r border-zinc-300 px-4 py-1.5 transition-colors duration-200 ${sheet === s.id ? 'bg-white font-bold text-ink shadow-[inset_0_2px_0_var(--color-scarlet)]' : 'hover:bg-white hover:text-ink'}`}>
                  <span className="max-w-48 truncate">{s.name}</span>
                  {s.id && <span className="font-normal tabular-nums text-muted">{s.count.toLocaleString()}</span>}
                </button>
              ))}
            </div>
          )}
          {view === 'sheet' && <span className={`shrink-0 self-center py-1 ${data.sheets.length ? '' : 'pl-4'}`}>{plural(data.total, 'row')}</span>}
          {view === 'sheet' && pages > 1 && (
            <span className="ml-auto flex shrink-0 items-center gap-3">
              <button type="button" className="underline underline-offset-4 disabled:no-underline disabled:opacity-40" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              Page {page + 1} of {pages}
              <button type="button" className="underline underline-offset-4 disabled:no-underline disabled:opacity-40" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
            </span>
          )}
        </div>
      )}

      {adding && <AddVendor group={group} onClose={() => setAdding(false)} />}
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
