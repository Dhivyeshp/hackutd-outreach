'use client';

import { useEffect, useMemo, useState } from 'react';
import { PageTitle } from '@/components/Shell';
import { Loading, Button, Notice, Section, Tabs, areaCls, inputCls } from '@/components/ui';
import { KIND_ADJ } from '@/lib/kind';
import { api } from '@/lib/client-api';
import { EmailPreview } from '@/components/EmailPreview';
import { useKind } from '@/components/KindContext';
import { contentFor, type Variant } from '@/lib/ab';
import { composeEmail } from '@/lib/compose';
import { lintTemplate } from '@/lib/linter';

interface Campaign {
  subject: string;
  body: string;
  followUpBody: string;
  htmlBody: string | null;
  mailingAddress: string;
  allowNonValid: boolean;
  active: boolean;
  maxPerOrganizer: number;
  needsApproval: boolean;
  footer: boolean;
  abEnabled: boolean;
  abPercentB: number;
  bSubject: string | null;
  bBody: string | null;
  bHtmlBody: string | null;
}
interface Sample {
  name: string;
  title: string;
  department: string;
  uni: string;
  company?: string;
  industry?: string;
  website?: string;
  location?: string;
  email: string;
}

const FALLBACK_SAMPLES: Record<'FACULTY' | 'SPONSOR', Sample> = {
  FACULTY: { name: 'Dr. Jane Smith', title: 'Associate Professor', department: 'Computer Science', uni: 'Example University', email: 'jane@example.edu' },
  SPONSOR: { name: '', title: '', department: '', uni: '', company: 'Example Corp', industry: 'Software', website: 'https://example.com', location: 'Dallas', email: 'partnerships@example.com' },
};

// Which Campaign fields hold the subject, text and HTML of each version.
const FIELDS = {
  A: { subject: 'subject', body: 'body', html: 'htmlBody' },
  B: { subject: 'bSubject', body: 'bBody', html: 'bHtmlBody' },
} as const;

export default function TemplatePage() {
  const { kind } = useKind();
  const [c, setC] = useState<Campaign | null>(null);
  const [sample, setSample] = useState<Sample>(FALLBACK_SAMPLES.FACULTY);
  const [version, setVersion] = useState<Variant>('A');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setC(null);
    setError('');
    setVersion('A');
    api<{ campaign: Campaign; sample: Sample | null }>(`/api/admin/template?kind=${kind}`)
      .then((d) => {
        setC(d.campaign);
        setSample(d.sample ?? FALLBACK_SAMPLES[kind]);
      })
      .catch((e: Error) => setError(e.message));
  }, [kind]);

  const shown = c && version === 'B' ? contentFor({ ...c, bSubject: c.bSubject ?? '', bBody: c.bBody ?? '' }, 'B') : c;
  const warnings = useMemo(() => (shown ? lintTemplate({ subject: shown.subject, body: shown.htmlBody?.trim() ? shown.htmlBody : shown.body }) : []), [shown]);
  const preview = useMemo(() => (shown ? composeEmail(shown, sample, { name: 'Your Name', title: 'Organizer', email: 'you@acmutd.co' }) : null), [shown, sample]);

  async function save() {
    if (!c) return;
    setError('');
    try {
      await api('/api/admin/template', { method: 'PUT', body: { ...c, kind } });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!c) return error ? <Notice tone="red">{error}</Notice> : <Loading what="page" />;
  const set = <K extends keyof Campaign>(k: K, v: Campaign[K]) => setC({ ...c, [k]: v });
  const f = FIELDS[version];
  const subject = (c[f.subject] as string | null) ?? '';
  const body = (c[f.body] as string | null) ?? '';
  const html = (c[f.html] as string | null) ?? '';
  const placeholders = kind === 'SPONSOR' ? '{{greeting}} {{company}} {{industry}} {{website}} {{location}} {{sender_name}} {{sender_title}} {{sender_email}}' : '{{name}} {{first_name}} {{last_name}} {{title}} {{department}} {{uni}} {{sender_name}}';
  const typeOf = (h: string | null) => (h?.trim() ? 'HTML' : 'plain text');

  return (
    <>
    <PageTitle actions={<Button onClick={save}>{saved ? 'Saved' : 'Save template'}</Button>}>{KIND_ADJ[kind]} template</PageTitle>
    <div className="grid gap-10 lg:grid-cols-2">
      <div className="space-y-5">
        {error && <Notice tone="red">{error}</Notice>}

        <div className="space-y-2 rounded-lg bg-wash p-4 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={c.abEnabled} onChange={(e) => set('abEnabled', e.target.checked)} /> A/B test two versions
          </label>
          <p className="text-xs text-muted">
            Contacts are split at random between two versions, and Results shows which one does better. Change one thing at a time, like only the subject, so you know what made the difference. Editing either version while the test runs starts the count again.
          </p>
          {c.abEnabled && (
            <label className="flex items-center gap-2">
              <span className="text-muted">Send version B to</span>
              <input
                className={`${inputCls} !w-20`}
                type="number"
                min={1}
                max={99}
                value={c.abPercentB}
                onChange={(e) => set('abPercentB', Math.min(99, Math.max(1, Number(e.target.value) || 50)))}
              />
              <span className="text-muted">% of contacts (A gets the rest)</span>
            </label>
          )}
        </div>

        {(c.abEnabled || c.bSubject || c.bBody) && (
          <Tabs
            label="Template version"
            value={version}
            onChange={setVersion}
            items={(['A', 'B'] as const).map((v) => ({ value: v, label: `Version ${v} (${typeOf(v === 'A' ? c.htmlBody : c.bHtmlBody)})` }))}
          />
        )}
        {version === 'B' && !c.bBody && (
          <Button variant="secondary" onClick={() => setC({ ...c, bSubject: c.subject, bBody: c.body })}>
            Start B as a copy of A
          </Button>
        )}

        <label className="block text-sm">
          <span className="mb-1 block font-medium">Subject{c.abEnabled ? ` (version ${version})` : ''}</span>
          <input className={inputCls} value={subject} onChange={(e) => set(f.subject, e.target.value as never)} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Body{c.abEnabled ? ` (version ${version})` : ''}</span>
          <textarea className={`${areaCls} h-64`} value={body} onChange={(e) => set(f.body, e.target.value as never)} />
          <span className="mt-1 block text-xs text-muted">{placeholders}</span>
        </label>
        <div className="space-y-2 text-sm">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={c.footer} onChange={(e) => set('footer', e.target.checked)} /> Add an opt-out line and mailing address at the end
          </label>
          {c.footer && (
            <label className="block pl-6">
              <span className="mb-1 block text-muted">Mailing address (plain-text emails only)</span>
              <input className={inputCls} value={c.mailingAddress} onChange={(e) => set('mailingAddress', e.target.value)} />
            </label>
          )}
        </div>
        <details key={version} open={!!html} className="text-sm">
          <summary className="cursor-pointer font-medium">Use an HTML design instead{c.abEnabled ? ` (version ${version})` : ''}</summary>
          <textarea
            className={`${areaCls} mt-2 h-40 font-mono text-xs`}
            aria-label="HTML template"
            value={html}
            placeholder="Paste a full HTML email here. It replaces the body above. Leave empty for a plain-text email."
            onChange={(e) => set(f.html, (e.target.value.trim() ? e.target.value : null) as never)}
          />
        </details>
        <label className="block border-t border-line pt-5 text-sm">
          <span className="mb-1 block font-medium">Follow-up</span>
          <textarea className={`${areaCls} h-40`} value={c.followUpBody} onChange={(e) => set('followUpBody', e.target.value)} />
          <span className="mt-1 block text-xs text-muted">Offered to the POC when nobody answers for 5 days, twice at most. They can change it before sending.</span>
        </label>
        <Section title="Sending rules" className="border-t border-line pt-5">
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={c.active} onChange={(e) => set('active', e.target.checked)} /> Campaign active
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={c.needsApproval} onChange={(e) => set('needsApproval', e.target.checked)} /> POCs need the team lead&apos;s approval before their emails go out
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={c.allowNonValid} onChange={(e) => set('allowNonValid', e.target.checked)} /> Also send to risky or unknown addresses
            </label>
            <label className="flex flex-wrap items-center gap-2">
              Give each person at most
              <input className={`${inputCls} !w-24`} type="number" min={1} max={5000} value={c.maxPerOrganizer} onChange={(e) => set('maxPerOrganizer', Number(e.target.value))} />
              contacts when sharing out
            </label>
          </div>
        </Section>
        {warnings.map((w) => (
          <Notice key={w.code}>{w.message}</Notice>
        ))}
      </div>

      <Section className="lg:sticky lg:top-10 lg:self-start" title={`Preview${c.abEnabled ? `, version ${version}` : ''}`}>
        {preview && (
          <div className="space-y-3">
            <div className="text-sm">
              <div className="text-muted">To: {sample.email}</div>
              <div className="mt-0.5 font-semibold">{preview.subject}</div>
            </div>
            <EmailPreview html={preview.html} text={preview.text} isHtmlTemplate={preview.isHtmlTemplate} height={640} />
          </div>
        )}
      </Section>
    </div>
    </>
  );
}
