'use client';

import { useEffect, useMemo, useState } from 'react';
import { PageTitle } from '@/components/Shell';
import { Loading, Button, Notice, Section, Tabs, areaCls, inputCls } from '@/components/ui';
import { KIND_ADJ } from '@/lib/kind';
import { api } from '@/lib/client-api';
import { EmailPreview } from '@/components/EmailPreview';
import { AttachButton, AttachedFiles, useAttach } from '@/components/Attach';
import { MAX_MAIL, sizeText, type ChatFileInfo } from '@/lib/file-types';
import { useKind } from '@/components/KindContext';
import { contentFor, type Variant } from '@/lib/ab';
import { composeEmail } from '@/lib/compose';
import { lintTemplate } from '@/lib/linter';
import { VendorTemplates } from '@/components/VendorTemplates';

interface Campaign {
  subject: string;
  body: string;
  followUpBody: string;
  followUpMore: string[];
  htmlBody: string | null;
  mailingAddress: string;
  allowNonValid: boolean;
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
  return kind === 'LOGISTICS' ? <VendorTemplates /> : <QueueTemplate kind={kind} />;
}

/** The template the queue sends, with its A/B test and sending rules. */
function QueueTemplate({ kind }: { kind: 'FACULTY' | 'SPONSOR' }) {
  const [c, setC] = useState<Campaign | null>(null);
  const [sample, setSample] = useState<Sample>(FALLBACK_SAMPLES.FACULTY);
  const [version, setVersion] = useState<Variant>('A');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [files, setFiles] = useState<ChatFileInfo[]>([]);
  const attaching = useAttach(files, setFiles);

  useEffect(() => {
    setC(null);
    setError('');
    setVersion('A');
    api<{ campaign: Campaign; files: ChatFileInfo[]; sample: Sample | null }>(`/api/admin/template?kind=${kind}`)
      .then((d) => {
        setC(d.campaign);
        setFiles(d.files);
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
      await api('/api/admin/template', { method: 'PUT', body: { ...c, kind, files: files.map((f) => f.id) } });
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
    <PageTitle actions={<Button disabled={!!attaching.uploading} onClick={save}>{saved ? 'Saved' : 'Save template'}</Button>}>{KIND_ADJ[kind]} template</PageTitle>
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
        <div {...attaching.drop} className={`space-y-2 rounded-lg text-sm ${attaching.over ? 'bg-blush' : ''}`}>
          <div className="flex items-center justify-between gap-4">
            <span className="font-medium">Attached to every first email</span>
            <AttachButton state={attaching} label={files.length ? 'Add a file' : 'Attach a file'} />
          </div>
          <AttachedFiles state={attaching} />
          <p className="text-xs text-muted">
            {files.length > 0 && `Goes on every email that has not left yet, including ones already queued${c.abEnabled ? ', in both versions' : ''}. `}Up to {sizeText(MAX_MAIL)} together. A first email with a file is more likely to land in spam, so for people you have never written to, a link in the text is safer.
          </p>
        </div>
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
        <div className="space-y-4 border-t border-line pt-5 text-sm">
          <div>
            <p className="font-medium">Follow-ups</p>
            <p className="mt-1 text-xs text-muted">Offered to the POC when nobody answers for 5 days, twice at most. They pick one of these or write their own, and can change it before sending.</p>
          </div>
          {[c.followUpBody, ...c.followUpMore].map((t, i) => (
            <div key={i}>
              <div className="mb-1 flex justify-between gap-4">
                <label htmlFor={`follow-up-${i}`} className="font-medium">Template {i + 1}</label>
                {i > 0 && <button type="button" className="text-muted hover:text-ink hover:underline" onClick={() => set('followUpMore', c.followUpMore.filter((_, at) => at !== i - 1))}>Remove</button>}
              </div>
              <textarea id={`follow-up-${i}`} className={`${areaCls} h-40`} value={t} onChange={(e) => (i ? set('followUpMore', c.followUpMore.map((m, at) => (at === i - 1 ? e.target.value : m))) : set('followUpBody', e.target.value))} />
            </div>
          ))}
          {c.followUpMore.length < 2 && <Button variant="secondary" onClick={() => set('followUpMore', [...c.followUpMore, ''])}>Add another follow-up</Button>}
        </div>
        <Section title="Sending rules" className="border-t border-line pt-5">
          <div className="space-y-3 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={c.needsApproval} onChange={(e) => set('needsApproval', e.target.checked)} /> POCs need a team lead&apos;s approval before their emails go out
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
            {files.length > 0 && <p className="text-sm text-muted">Attached: {files.map((f) => f.name).join(', ')}</p>}
          </div>
        )}
      </Section>
    </div>
    </>
  );
}
