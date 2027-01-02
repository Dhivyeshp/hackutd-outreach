'use client';

import { useEffect, useState } from 'react';
import type { SkipReason } from '@/lib/batch';
import { api } from '@/lib/client-api';
import { EmailPreview } from './EmailPreview';
import { useKind } from './KindContext';
import { SKIP_TEXT, type Preview } from './SendDialog';
import { Tabs } from './ui';

interface Seen {
  previews: Preview[];
  attachments: string[];
  skipped?: Partial<Record<SkipReason, number>>;
}

/** The template as it will arrive: made-up details until someone is picked, then each person's own. */
export function TemplatePreview({ ids }: { ids: string[] }) {
  const { kind } = useKind();
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const [failed, setFailed] = useState('');
  const [version, setVersion] = useState<'A' | 'B'>('A');
  const n = Math.min(at, Math.max(ids.length - 1, 0));
  const id = ids[n] ?? '';
  const now = seen[id];

  useEffect(() => {
    if (now) return;
    let stale = false;
    // Someone clicking through quickly only asks for the one they stop at.
    const t = setTimeout(() => {
      api<Seen>('/api/contacts/send', { body: { kind, ids: id ? [id] : [], dryRun: true } }).then(
        (d) => { if (!stale) { setSeen((s) => ({ ...s, [id]: d })); setFailed(''); } },
        (e: Error) => !stale && setFailed(e.message),
      );
    }, 120);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [id, kind, now]);

  const email = now?.previews.find((p) => p.variant === version) ?? now?.previews[0];
  const why = Object.keys(now?.skipped ?? {})[0] as SkipReason | undefined;
  const step = 'grid size-7 place-items-center rounded-full hover:bg-wash disabled:opacity-40';
  return (
    <section aria-label="What they get" className="space-y-3" aria-busy={!now && !failed}>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h3 className="font-semibold">{id ? 'What they get' : 'What they get, with made-up details'}</h3>
        {ids.length > 1 && (
          <div className="flex items-center gap-1 tabular-nums text-muted">
            <button type="button" aria-label="Previous person" className={step} disabled={!n} onClick={() => setAt(n - 1)}>‹</button>
            {n + 1} of {ids.length}
            <button type="button" aria-label="Next person" className={step} disabled={n === ids.length - 1} onClick={() => setAt(n + 1)}>›</button>
          </div>
        )}
      </div>
      {failed && !now ? <p role="alert">{failed}</p> : !now ? <p className="text-muted">Filling it in…</p> : !email ? (
        <p>This person won&apos;t get an email: they&apos;re {why ? SKIP_TEXT[why] : 'not on your list'}.</p>
      ) : (
        <>
          {now.previews.length > 1 && <Tabs label="Version" value={version} onChange={setVersion} items={[{ value: 'A', label: 'Version A' }, { value: 'B', label: 'Version B' }]} />}
          <div>
            <div className="break-words text-muted">From {email.from} to {email.to}</div>
            <div className="break-words font-semibold">{email.subject}</div>
          </div>
          <EmailPreview html={email.html} text={email.text} isHtmlTemplate={email.isHtmlTemplate} height={320} />
          {now.attachments.length > 0 && <p className="text-muted">Attached: {now.attachments.join(', ')}</p>}
        </>
      )}
    </section>
  );
}
