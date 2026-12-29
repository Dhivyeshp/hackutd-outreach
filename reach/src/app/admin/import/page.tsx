'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useKind } from '@/components/KindContext';
import { PageTitle } from '@/components/Shell';
import { BackButton } from '@/components/ThreadBar';
import { Button, Notice, Section, areaCls, inputCls, linkCls, plural, tdCls, thCls } from '@/components/ui';
import { api } from '@/lib/client-api';
import { matchPoc } from '@/lib/contact-cell';
import { guessMapping, importRows, parseCsv, type ContactField, type Mapping } from '@/lib/csv-import';
import { byCompany, KIND_LABEL, TEAM, type Kind } from '@/lib/kind';
import { GROUP_LABEL, GROUPS, type Group } from '@/lib/logistics';
import { countEmails, tidySheet, toGrid, type SheetLayout } from '@/lib/sheet-layout';
import { keepSheet } from '@/lib/open-sheet';
import { STAGES, STAGE_LABEL, type Stage } from '@/lib/stage';

type FieldDef = [ContactField, string];
const TRACKING: FieldDef[] = [['poc', 'POC (assigned to)'], ['stage', 'Status'], ['notes', 'Notes'], ['lastFollowUp', 'Last follow-up'], ['nextFollowUp', 'Next follow-up'], ['verification', 'Email verification result']];
const FIELDS: Record<Kind, FieldDef[]> = {
  FACULTY: [['email', 'Email (required)'], ['name', 'Name'], ['title', 'Title'], ['department', 'Department'], ['uni', 'University'], ...TRACKING],
  SPONSOR: [['email', 'Email (required)'], ['company', 'Company'], ['name', 'Contact person'], ['title', 'Their title'], ['website', 'Website'], ['industry', 'Industry'], ['location', 'Location'], ...TRACKING],
  LOGISTICS: [['company', 'Vendor (required)'], ['email', 'Email or contact info'], ['name', 'Contact person'], ['item', 'Meal or item'], ['quote', 'Quote'], ['phone', 'Phone'], ['website', 'Website or form'], ['location', 'Location'], ...TRACKING.filter(([f]) => f !== 'verification')],
};

interface Person {
  id: string;
  name: string;
  email: string;
  teams: Kind[];
  disabled: boolean;
  gmailConnected: boolean;
}
interface Result {
  sheetId: string | null;
  /** Companies in this sheet that Industry has too. */
  overlap: string[];
  summary: { imported: number; updated: number; duplicates: number; undeliverable: number; notOnTeam: string[] };
}
interface Scan {
  checked: number;
  undeliverable: number;
  unknownDomains: number;
  examples: string[];
}

export default function ImportPage() {
  const { kind } = useKind();
  const vendors = kind === 'LOGISTICS';
  const needed: ContactField = vendors ? 'company' : 'email';
  const [group, setGroup] = useState<Group | ''>('');
  const [pasted, setPasted] = useState('');
  const [read, setRead] = useState<{ kind: Kind; layout: SheetLayout } | null>(null);
  // What the AI found depends on the list being imported, so switching lists starts over.
  const layout = read?.kind === kind ? read.layout : null;
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [reading, setReading] = useState(false);
  const [mapping, setMapping] = useState<Mapping>({});
  const [owners, setOwners] = useState<Record<string, string | null>>({});
  const [name, setName] = useState('');
  const [updateExisting, setUpdate] = useState(true);
  const [everyone, setPeople] = useState<Person[]>([]);
  // Only this team's people can be given its contacts.
  const people = useMemo(() => everyone.filter((p) => p.teams.includes(kind)), [everyone, kind]);
  const [result, setResult] = useState<Result | null>(null);
  const [ticked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const picked = useMemo(() => new Set(people.filter((p) => ticked.has(p.id)).map((p) => p.id)), [people, ticked]);
  const [maxEach, setMaxEach] = useState('');
  const [scan, setScan] = useState<Scan | null>(null);
  const [assignMsg, setAssignMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Person[]>('/api/admin/organizers')
      .then((list) => setPeople(list.filter((p) => !p.disabled)))
      .catch((e: Error) => setError(e.message));
  }, []);

  const grid = useMemo(() => toGrid(pasted), [pasted]);
  const tidy = useMemo(() => (layout ? tidySheet(grid, layout.lists.filter((_, i) => chosen.has(i)), layout.statuses) : null), [grid, layout, chosen]);
  // Everything below works on this: the sheet as pasted, or the table the AI's reading turned it into.
  const text = tidy ? tidy.csv : pasted;
  const paste = (next: string) => {
    setPasted(next);
    setRead(null);
  };

  const parsed = useMemo(() => (text.trim() ? parseCsv(text) : null), [text]);
  useEffect(() => {
    setMapping(tidy ? tidy.mapping : parsed ? guessMapping(parsed.headers, kind) : {});
    setResult(null);
  }, [parsed, tidy, kind]);

  // The same parser the server uses, so what you see here is what gets imported.
  const preview = useMemo(() => {
    const column = mapping[needed];
    if (!parsed || !column || !parsed.headers.includes(column)) return null;
    return importRows(parsed.rows, mapping, new Set(), kind);
  }, [parsed, mapping, kind, needed]);
  const pocs = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of preview?.contacts ?? []) if (c.poc) n.set(c.poc, (n.get(c.poc) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]);
  }, [preview]);
  useEffect(() => {
    // Keep accounts already picked by hand: this runs again when a status or a ticked list changes.
    setOwners((picked) => Object.fromEntries(pocs.map(([poc]) => [poc, people.find((p) => p.id === picked[poc])?.id ?? matchPoc(poc, people)?.id ?? null])));
  }, [pocs, people]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const organize = () =>
    run(async () => {
      setReading(true);
      try {
        const found = await api<SheetLayout>('/api/admin/contacts/organize', { body: { csv: pasted, kind } });
        if (!found.lists.length) throw new Error("The AI didn't find a list of contacts in this sheet");
        setChosen(new Set(found.lists.flatMap((l, i) => (l.kind === kind ? [i] : []))));
        setRead({ kind, layout: found });
      } finally {
        setReading(false);
      }
    });
  const setStatus = (at: number, stage: Stage) => setRead((r) => r && { ...r, layout: { ...r.layout, statuses: r.layout.statuses.map((s, i) => (i === at ? { ...s, stage } : s)) } });
  const doImport = () =>
    run(async () => {
      const r = await api<Result>('/api/admin/contacts/import', { body: { csv: text, sheet: name, mapping, kind, owners, updateExisting, ...(vendors && group ? { category: group } : {}) } });
      setResult(r);
      // Contacts opens on the sheet that was just brought in.
      if (r.sheetId) keepSheet(kind, r.sheetId);
    });
  const doScan = (dryRun: boolean) => run(async () => setScan(await api<Scan>('/api/admin/contacts/check', { body: { kind, dryRun } })));
  const doAssign = () =>
    run(async () => {
      const r = await api<{ assigned: number; leftUnassigned: number }>('/api/admin/assign', {
        body: { kind, ...(picked.size ? { userIds: [...picked] } : {}), ...(Number(maxEach) > 0 ? { max: Number(maxEach) } : {}) },
      });
      setAssignMsg(`Assigned ${plural(r.assigned, 'contact')}. ${r.leftUnassigned} left without a POC.`);
    });

  const ready = preview?.contacts.filter((c) => c.stage === 'NEW').length ?? 0;
  const missing = pocs.filter(([poc]) => !owners[poc]);
  const unreadable = !!parsed && !layout && !preview?.contacts.length;
  const word = KIND_LABEL[kind].toLowerCase();

  return (
    <div className="max-w-5xl space-y-9">
      <div>
        <PageTitle><span className="flex items-center gap-1"><BackButton home="/contacts" className="-ml-2" />Import {word}</span></PageTitle>
        <ol className="mb-3 list-inside list-decimal text-sm">
          <li>In your Google Sheet, click a cell and press Ctrl+A (Cmd+A on Mac), then copy.</li>
          <li>Click the box below and paste. Include the header row.</li>
        </ol>
        <textarea className={`${areaCls} h-32 whitespace-pre font-mono text-xs`} aria-label="Pasted sheet" placeholder="Paste here" value={pasted} disabled={reading} onChange={(e) => paste(e.target.value)} />
        <label className="mt-2 block text-sm text-muted">
          Or choose a CSV file:{' '}
          <input type="file" accept=".csv,.tsv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; paste(await f.text()); setName(f.name.replace(/\.[^.]+$/, '').slice(0, 60)); }} />
        </label>
        {pasted.trim() && !layout && (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button variant={unreadable ? undefined : 'secondary'} disabled={busy} onClick={organize}>{reading ? 'Reading your sheet…' : 'Sort it out with AI'}</Button>
            <p className="max-w-xl text-sm text-muted" role="status">
              {reading ? 'This can take up to a minute.' : unreadable ? "This sheet isn't a plain table SPARK can read. AI can find the contacts in it." : 'Use this if the columns or contacts below look wrong.'} Email addresses and phone numbers are hidden from the AI.
            </p>
          </div>
        )}
        {error && <div className="mt-3"><Notice tone="red">{error}</Notice></div>}
      </div>

      {layout && (
        <Section title={`${plural(layout.lists.length, 'list')} found in your sheet`} aside="Tick the ones to import, then check the contacts below.">
          <ul className="space-y-2 text-sm">
            {layout.lists.map((l, i) => (
              <li key={i}>
                <label className="flex items-baseline gap-2">
                  <input type="checkbox" className="translate-y-0.5" checked={chosen.has(i)} onChange={() => { const next = new Set(chosen); if (!next.delete(i)) next.add(i); setChosen(next); }} />
                  <span>
                    <span className="font-medium">{l.title || `List ${i + 1}`}</span>{' '}
                    <span className="text-muted">
                      {countEmails(grid, l)} email addresses{vendors && ' (vendors without one come in too)'}, {l.direction === 'down' ? 'rows' : 'columns'} {l.first} to {l.last}
                      {l.kind !== kind && (l.kind === 'OTHER' ? `. Doesn't look like ${word}` : `. Looks like ${KIND_LABEL[l.kind].toLowerCase()}`)}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {layout.statuses.length > 0 && (
            <>
              <p className="mb-2 mt-5 text-sm">How each status was read. {vendors ? 'Fix any that look wrong.' : <>Only <b>{STAGE_LABEL.NEW}</b> gets a first email, so check those.</>}</p>
              <div className="grid max-h-80 gap-x-8 gap-y-2 overflow-y-auto sm:grid-cols-2">
                {layout.statuses.map((s, i) => (
                  <label key={s.text} className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate" title={s.text}>{s.text}</span>
                    <select className={`${inputCls} !w-40 shrink-0`} value={s.stage} onChange={(e) => setStatus(i, e.target.value as Stage)}>
                      {STAGES.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </>
          )}
          <button type="button" className={`${linkCls} mt-4 text-sm`} onClick={() => setRead(null)}>Go back to the sheet as pasted</button>
        </Section>
      )}

      {parsed && !layout && (
        <Section title="Columns" aside="Matched from your headers. Fix any that look wrong.">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {FIELDS[kind].map(([key, label]) => (
              <label key={key} className="text-sm">
                <span className="mb-1 block text-muted">{label}</span>
                <select className={inputCls} value={mapping[key] ?? ''} onChange={(e) => setMapping({ ...mapping, [key]: e.target.value || undefined })}>
                  <option value="">Not in this sheet</option>
                  {parsed.headers.map((h) => <option key={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
        </Section>
      )}

      {pocs.length > 0 && (
        <Section title="Who sends to whom" aside="Each contact is emailed from their POC's own Gmail.">
          <table className="text-sm">
            <thead><tr>{['In your sheet', 'Contacts', 'SPARK account'].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">
              {pocs.map(([poc, n]) => {
                const p = people.find((x) => x.id === owners[poc]);
                return (
                  <tr key={poc}>
                    <td className={`${tdCls} !align-middle`}>{poc}</td>
                    <td className={`${tdCls} !align-middle tabular-nums`}>{n}</td>
                    <td className={tdCls}>
                      <span className="flex items-center gap-3">
                        <select className={`${inputCls} !w-64`} aria-label={`Account for ${poc}`} value={owners[poc] ?? ''} onChange={(e) => setOwners({ ...owners, [poc]: e.target.value || null })}>
                          <option value="">Not on this team yet</option>
                          {people.map((x) => <option key={x.id} value={x.id}>{x.name || x.email}</option>)}
                        </select>
                        {p && !p.gmailConnected && <span className="font-medium text-red-700">Needs to connect Gmail</span>}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {missing.length > 0 && (
            <p className="mt-3 text-sm text-muted">
              Contacts for {missing.map(([p]) => p).join(', ')} are saved under that name but can&apos;t be emailed yet. <Link href="/admin/organizers" className={linkCls}>Put them on {TEAM[kind].name}</Link>, then paste the sheet again.
            </p>
          )}
        </Section>
      )}

      {preview && (
        <Section title={`${plural(preview.contacts.length, 'contact')} found`} aside={vendors ? `${plural(preview.contacts.filter((c) => !c.email).length, 'vendor')} without an email address` : `${ready} not contacted yet, ${preview.contacts.length - ready} already in progress and safe from cold emails`}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-line"><tr>{[byCompany(kind) ? 'Company' : 'University', 'Contact', 'Email', 'POC', 'Status'].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {preview.contacts.slice(0, 8).map((c, i) => (
                  <tr key={i}>
                    <td className={tdCls}>{byCompany(kind) ? c.company : c.uni}</td><td className={tdCls}>{c.name}</td><td className={tdCls}>{c.email || c.phone || 'No email'}</td><td className={tdCls}>{c.poc}</td><td className={tdCls}>{STAGE_LABEL[c.stage]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.contacts.length > 8 && <p className="mt-2 text-sm text-muted">and {preview.contacts.length - 8} more</p>}
          {preview.rejected.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium">{plural(preview.rejected.length, 'row')} left out, {vendors ? 'only a name in them' : 'no email address'}</summary>
              <ul className="mt-2 space-y-1 text-muted">{preview.rejected.slice(0, 50).map((r) => <li key={r.row}>{layout ? '' : `Row ${r.row}: `}{r.value || 'blank'}</li>)}</ul>
            </details>
          )}
          {vendors && (
            <label className="mt-5 block max-w-md text-sm">
              <span className="mb-1 block font-medium">What are these vendors for?</span>
              <select className={inputCls} value={group} onChange={(e) => setGroup(e.target.value as Group)}>
                <option value="" disabled>Pick one…</option>
                {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
              </select>
            </label>
          )}
          <label className="mt-5 block max-w-md text-sm">
            <span className="mb-1 block font-medium">Name this sheet</span>
            <input className={inputCls} maxLength={60} placeholder={{ FACULTY: 'UTD faculty', SPONSOR: 'Fall sponsors', LOGISTICS: 'Food vendors 2027' }[kind]} value={name} onChange={(e) => setName(e.target.value)} />
            <span className="mt-1 block text-muted">It gets its own tab on Contacts. Use the name of a sheet you already have to add to it.</span>
          </label>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <Button disabled={busy || !name.trim() || (vendors && !group)} onClick={doImport}>{busy ? 'Importing…' : `Import ${plural(preview.contacts.length, 'contact')}`}</Button>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={updateExisting} onChange={(e) => setUpdate(e.target.checked)} /> Update POC, status and notes on contacts already in SPARK
            </label>
          </div>
          {result && (
            <div className="mt-4">
              <Notice tone="green">
                {plural(result.summary.imported, 'new contact')} added, {result.summary.updated} updated.
                {result.summary.undeliverable > 0 && ` ${result.summary.undeliverable} marked as bad addresses because the domain can't receive email.`}{result.summary.notOnTeam.length > 0 && ` ${result.summary.notOnTeam.join(', ')} can't be POC because they are not on ${TEAM[kind].name}.`} <Link href="/contacts" className="font-medium underline underline-offset-2">Go to contacts</Link>
              </Notice>
              {result.overlap.length > 0 && <div className="mt-2"><Notice>Industry already has {result.overlap.join(', ')}. Open them here to see who to check with before you reach out.</Notice></div>}
            </div>
          )}
        </Section>
      )}

      <Section title={`Share out ${word} with no POC`}>
        <p className="mb-3 text-sm text-muted">Deals them out in turn. Contacts whose sheet already names a POC are left for that person.</p>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {people.map((p) => (
            <label key={p.id} className="flex items-center gap-2">
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => { const next = new Set(picked); if (!next.delete(p.id)) next.add(p.id); setPicked(next); }} />
              {p.name || p.email}
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <Button variant="secondary" disabled={busy} onClick={doAssign}>{picked.size ? `Share between ${picked.size} selected` : 'Share between everyone'}</Button>
          <label className="flex items-center gap-2">up to <input className={`${inputCls} !w-20`} inputMode="numeric" placeholder="any" value={maxEach} onChange={(e) => setMaxEach(e.target.value.replace(/\D/g, ''))} /> each</label>
        </div>
        {assignMsg && <p className="mt-3 text-sm" role="status">{assignMsg}</p>}
      </Section>

      <Section title="Check for dead domains">
        <p className="mb-3 max-w-3xl text-sm text-muted">Finds addresses whose domain can&apos;t receive email at all. It can&apos;t spot a wrong mailbox at a real company. New imports are checked automatically.</p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button variant="secondary" disabled={busy} onClick={() => doScan(true)}>Check unsent {word}</Button>
          {scan && (scan.undeliverable ? <Button variant="danger" disabled={busy} onClick={() => doScan(false)}>Never email these {scan.undeliverable}</Button> : null)}
          {scan && <span role="status">{plural(scan.checked, 'contact')} checked, {scan.undeliverable} on dead domains{scan.examples.length ? `: ${scan.examples.join(', ')}` : ''}.{scan.unknownDomains > 0 && ` ${plural(scan.unknownDomains, 'domain')} couldn't be looked up.`}</span>}
        </div>
      </Section>
    </div>
  );
}
