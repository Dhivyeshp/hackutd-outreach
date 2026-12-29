'use client';

import { useState } from 'react';
import { api } from '@/lib/client-api';
import { openDraft } from '@/lib/draft';
import { FOOD_CHECKS, GROUP_LABEL, GROUPS, MEALS, type Group } from '@/lib/logistics';
import { say } from '@/lib/outbox';
import { CHAT_EVENT } from './TeamChat';
import { Button, inputCls, linkCls, Notice } from './ui';

export interface Vendor {
  category: Group | '';
  item: string;
  quote: string;
  phone: string;
  website: string;
  checks: string[];
  /** Industry has this company too. */
  overlap: { company: string; poc: string } | null;
  /** What their first email starts from. Null when there is nothing for this person to send. */
  first: { allowed: boolean; subject: string; text: string } | null;
}
const linkTo = (site: string) => (/^https?:\/\//i.test(site) ? site : `https://${site}`);

/** What Logistics keeps about a vendor, and how they were reached: by email, by phone or through a form. */
export function VendorPanel({ id, email, status, canEdit, vendor: v, reload }: { id: string; email: string; status: string; canEdit: boolean; vendor: Vendor; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function run(work: () => Promise<string>) {
    setBusy(true);
    try {
      const said = await work();
      await reload();
      if (said) say(said);
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    } finally {
      setBusy(false);
    }
  }
  const save = (edit: Partial<Vendor>) => run(async () => { await api('/api/contacts', { method: 'PATCH', body: { ids: [id], ...edit } }); return ''; });
  const log = (action: 'called' | 'form') => run(async () => {
    await api(`/api/contacts/${id}`, { body: { action, note } });
    setNote('');
    window.dispatchEvent(new Event(CHAT_EVENT));
    return action === 'called' ? 'Call noted in the team chat.' : 'Form noted in the team chat.';
  });
  const ask = () => run(async () => {
    const r = await api<{ needsApproval: boolean }>('/api/contacts/send', { body: { kind: 'LOGISTICS', ids: [id], dryRun: false } });
    return r.needsApproval ? 'Your lead can see it under Approvals. You can write once they say yes.' : '';
  });
  const write = () => {
    try {
      openDraft({ to: [email], subject: v.first!.subject, text: v.first!.text });
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    }
  };
  const field = (key: 'item' | 'quote' | 'phone' | 'website', label: string, hint: string, max: number) => (
    <label className="block">
      <span className="mb-1 block text-muted">{label}{key === 'website' && v.website && <a className={`${linkCls} ml-2`} href={linkTo(v.website)} target="_blank" rel="noreferrer">Open</a>}</span>
      <input key={v[key]} className={inputCls} placeholder={hint} maxLength={max} list={key === 'item' && v.category === 'FOOD' ? 'meals' : undefined} disabled={!canEdit} defaultValue={v[key]} onBlur={(e) => { const next = e.target.value.trim(); if (next !== v[key]) void save({ [key]: next }); }} />
    </label>
  );
  const unsent = status === 'PENDING' || status === 'INVALID';

  return (
    <section aria-label="Vendor details" className="mb-5 mt-4 space-y-5 text-sm">
      {v.overlap && <Notice>Industry already has {v.overlap.company}{v.overlap.poc ? `, and ${v.overlap.poc} is on it. Check with them` : '. Check with them'} before you reach out.</Notice>}
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-muted">Group</span>
          <select className={inputCls} disabled={!canEdit} value={v.category} onChange={(e) => save({ category: e.target.value as Group })}>
            {!v.category && <option value="" disabled>Pick one…</option>}
            {GROUPS.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
          </select>
        </label>
        {field('item', v.category === 'FOOD' ? 'Which meal' : 'Which item', v.category === 'FOOD' ? 'Saturday lunch' : 'T-shirts', 200)}
        {field('quote', 'Quote', '$9.50 a meal', 200)}
        {field('phone', 'Phone', 'Not added', 60)}
        {field('website', 'Website or form', 'Not added', 300)}
        {(unsent || !email) && (
          <label className="block">
            <span className="mb-1 block text-muted">Email</span>
            <input key={email} type="email" className={inputCls} placeholder="No address yet" maxLength={254} disabled={!canEdit || !unsent} defaultValue={email} onBlur={(e) => { const next = e.target.value.trim(); if (next && next !== email) void run(async () => { await api(`/api/contacts/${id}`, { body: { action: 'email', email: next } }); return 'Address saved.'; }); else e.target.value = email; }} />
          </label>
        )}
        <datalist id="meals">{MEALS.map((m) => <option key={m} value={m} />)}</datalist>
      </div>
      {v.category === 'FOOD' && (
        <fieldset disabled={!canEdit || busy}>
          <legend className="mb-1.5 font-bold">Before we order ({FOOD_CHECKS.filter((c) => v.checks.includes(c.id)).length} of {FOOD_CHECKS.length})</legend>
          <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {FOOD_CHECKS.map((c) => (
              <label key={c.id} className="flex items-center gap-2">
                <input type="checkbox" checked={v.checks.includes(c.id)} onChange={(e) => save({ checks: e.target.checked ? [...v.checks, c.id] : v.checks.filter((x) => x !== c.id) })} />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {v.first && (v.first.allowed ? <Button disabled={busy} onClick={write}>Write the first email</Button> : <Button disabled={busy} onClick={ask}>Ask a lead</Button>)}
          <input className={`${inputCls} min-w-40 max-w-80 flex-1`} aria-label="What happened" placeholder="What happened (optional)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="secondary" disabled={busy} onClick={() => log('called')}>Called</Button>
          <Button variant="secondary" disabled={busy} onClick={() => log('form')}>Filled out form</Button>
          {v.first && !v.first.allowed && <p className="w-full text-muted">Your first email to a vendor needs a lead&apos;s yes. After that you write and send it yourself.</p>}
        </div>
      )}
    </section>
  );
}
