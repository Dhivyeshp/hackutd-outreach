'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/client-api';
import { GROUP_LABEL, GROUPS, type Group } from '@/lib/logistics';
import { renderTemplate } from '@/lib/template';
import { PageTitle } from './Shell';
import { areaCls, Button, inputCls, Loading, Notice, Section, Tabs } from './ui';

interface Texts {
  starters: Record<Group, { subject: string; body: string }>;
  followUpBody: string;
  followUpMore: string[];
  needsApproval: boolean;
  footer: boolean;
}
const SAMPLE = { name: '', company: 'Example Kitchen' };
const SENDER = { name: 'Your Name', title: 'Logistics Lead', email: 'you@acmutd.co' };

/** What Logistics starts from: a first email for food, swag and in-kind, and the follow-ups for all three. */
export function VendorTemplates() {
  const [t, setT] = useState<Texts | null>(null);
  const [group, setGroup] = useState<Group>('FOOD');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Texts>('/api/admin/starters').then(setT, (e: Error) => setError(e.message));
  }, []);
  if (!t) return error ? <Notice tone="red">{error}</Notice> : <Loading what="page" />;

  const set = (next: Partial<Texts>) => setT({ ...t, ...next });
  const now = t.starters[group];
  const edit = (next: Partial<typeof now>) => set({ starters: { ...t.starters, [group]: { ...now, ...next } } });
  async function save() {
    setError('');
    try {
      await api('/api/admin/starters', { method: 'PUT', body: t });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <PageTitle actions={<Button onClick={save}>{saved ? 'Saved' : 'Save templates'}</Button>}>Vendor templates</PageTitle>
      <div className="grid gap-10 lg:grid-cols-2">
        <div className="space-y-5 text-sm">
          {error && <Notice tone="red">{error}</Notice>}
          <p className="text-muted">Nothing here goes out by itself. When someone opens a vendor and presses Write the first email, this is what they start from. They can change it before they send it.</p>
          <Tabs label="Kind of vendor" value={group} onChange={setGroup} items={GROUPS.map((g) => ({ value: g, label: GROUP_LABEL[g] }))} />
          <label className="block">
            <span className="mb-1 block font-medium">Subject</span>
            <input className={inputCls} maxLength={200} value={now.subject} onChange={(e) => edit({ subject: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block font-medium">First email</span>
            <textarea className={`${areaCls} h-80`} value={now.body} onChange={(e) => edit({ body: e.target.value })} />
            <span className="mt-1 block text-xs text-muted">{'{{greeting}} {{company}} {{first_name}} {{sender_name}} {{sender_title}} {{sender_email}}'}</span>
          </label>
          <div className="space-y-4 border-t border-line pt-5">
            <div>
              <p className="font-medium">Follow-ups</p>
              <p className="mt-1 text-xs text-muted">The same for food, swag and in-kind. Offered when nobody answers for 5 days, twice at most.</p>
            </div>
            {[t.followUpBody, ...t.followUpMore].map((text, i) => (
              <div key={i}>
                <div className="mb-1 flex justify-between gap-4">
                  <label htmlFor={`follow-up-${i}`} className="font-medium">Template {i + 1}</label>
                  {i > 0 && <button type="button" className="text-muted hover:text-ink hover:underline" onClick={() => set({ followUpMore: t.followUpMore.filter((_, at) => at !== i - 1) })}>Remove</button>}
                </div>
                <textarea id={`follow-up-${i}`} className={`${areaCls} h-36`} value={text} onChange={(e) => set(i ? { followUpMore: t.followUpMore.map((m, at) => (at === i - 1 ? e.target.value : m)) } : { followUpBody: e.target.value })} />
              </div>
            ))}
            {t.followUpMore.length < 2 && <Button variant="secondary" onClick={() => set({ followUpMore: [...t.followUpMore, ''] })}>Add another follow-up</Button>}
          </div>
          <Section title="Rules" className="border-t border-line pt-5">
            <div className="space-y-3">
              <label className="flex items-center gap-2"><input type="checkbox" checked={t.needsApproval} onChange={(e) => set({ needsApproval: e.target.checked })} /> Organizers need a lead&apos;s yes before their first email to a vendor</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={t.footer} onChange={(e) => set({ footer: e.target.checked })} /> Add an opt-out line and mailing address at the end</label>
            </div>
          </Section>
        </div>
        <Section className="lg:sticky lg:top-10 lg:self-start" title={`${GROUP_LABEL[group]} preview`}>
          <p className="text-sm font-semibold">{renderTemplate(now.subject, SAMPLE, SENDER)}</p>
          <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed">{renderTemplate(now.body, SAMPLE, SENDER)}</p>
        </Section>
      </div>
    </>
  );
}
