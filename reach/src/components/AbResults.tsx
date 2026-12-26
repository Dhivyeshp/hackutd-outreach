'use client';

import Link from 'next/link';
import { MIN_PER_VERSION, type AbReport, type VersionStats } from '@/lib/ab-stats';
import { Person, Section, linkCls, plural, tdCls, thCls } from './ui';

export interface AbData extends AbReport {
  running: boolean;
  percentB: number;
  startedAt: string | null;
  subjects: { A: string; B: string };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const points = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)} pts`;
const hours = (h: number | null) => (h === null ? 'n/a' : h < 1 ? 'under an hour' : h < 48 ? plural(Math.round(h), 'hour') : plural(Math.round(h / 24), 'day'));

function verdict(ab: AbData): { head: string; detail: string } {
  const lead = ab.diff === 0 ? 'Both versions have the same reply rate.' : `B's reply rate is ${Math.abs(ab.diff * 100).toFixed(1)} points ${ab.diff > 0 ? 'higher' : 'lower'} than A's.`;
  const gap = `${lead} The true gap is likely between ${points(ab.diffLow)} and ${points(ab.diffHigh)}.`;
  if (ab.verdict === 'too_early') {
    return { head: 'Too early to say', detail: `Each version needs at least ${MIN_PER_VERSION} delivered emails. So far A has ${ab.A.delivered} and B has ${ab.B.delivered}.` };
  }
  if (ab.verdict === 'tie') {
    const need = ab.neededPerVersion;
    const more = need === null ? 'The rates are identical so far.' : `Confirming a gap this size would take about ${need.toLocaleString()} delivered emails per version.`;
    // Close calls: the range and the stricter exact test can disagree right at the edge, so say "ahead", not "winner".
    const leaning = ab.diffLow > 0 ? 'B' : ab.diffHigh < 0 ? 'A' : null;
    return { head: leaning ? `Version ${leaning} is ahead, but not by enough to be sure` : 'No clear winner', detail: `${gap} ${more}` };
  }
  return { head: `Version ${ab.verdict} gets more replies`, detail: `${gap} If the versions were equal, a gap this big would show up ${ab.pValue < 0.001 ? 'less than 0.1%' : pct(ab.pValue)} of the time.` };
}

/** Reply rate for each version with the range the true rate plausibly sits in. Overlapping bars mean "can't tell yet". */
function RangeChart({ A, B }: { A: VersionStats; B: VersionStats }) {
  const top = Math.max(A.replyHigh, B.replyHigh, 0.05);
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25].find((s) => top / s <= 5) ?? 0.25;
  const max = Math.min(1, Math.ceil(top / step - 1e-9) * step);
  const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
  const x = (v: number) => `${(v / max) * 100}%`;
  return (
    <figure className="max-w-2xl">
      <figcaption className="mb-2 text-sm">
        Reply rate, share of delivered emails <span className="text-muted">(line shows the 95% likely range)</span>
      </figcaption>
      <div className="grid grid-cols-[76px_1fr] text-sm">
        {([['A', A, 'bg-va'], ['B', B, 'bg-vb']] as const).map(([v, s, color]) => (
          <div key={v} className="contents">
            <div className="flex h-12 items-center">Version {v}</div>
            <div
              tabIndex={0}
              aria-label={`Version ${v}: ${pct(s.replyRate)}, likely between ${pct(s.replyLow)} and ${pct(s.replyHigh)}`}
              className="group relative h-12"
            >
              {ticks.map((t) => <span key={t} className="absolute inset-y-0 w-px bg-line" style={{ left: x(t) }} />)}
              {s.delivered > 0 && (
                <>
                  <span className={`sweep absolute top-[31px] h-0.5 ${color}`} style={{ left: x(s.replyLow), width: x(s.replyHigh - s.replyLow) }} />
                  <span className={`dot-in absolute top-[26px] size-3 -translate-x-1/2 rounded-full ring-2 ring-white ${color}`} style={{ left: x(s.replyRate) }} />
                  <span className="dot-in absolute top-1 -translate-x-1/2 bg-white px-1 text-xs font-semibold tabular-nums" style={{ left: `clamp(20px, ${x(s.replyRate)}, calc(100% - 20px))` }}>
                    {pct(s.replyRate)}
                  </span>
                  <span className="pointer-events-none invisible absolute left-1/2 top-full z-10 opacity-0 transition duration-150 -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:visible group-hover:opacity-100 group-focus:visible group-focus:opacity-100">
                    {s.replied} of {s.delivered} replied. Likely {pct(s.replyLow)} to {pct(s.replyHigh)}
                  </span>
                </>
              )}
            </div>
          </div>
        ))}
        <span />
        <div className="relative h-5 text-xs text-muted">
          {ticks.map((t) => <span key={t} className="absolute -translate-x-1/2 tabular-nums" style={{ left: x(t) }}>{Math.round(t * 100)}%</span>)}
        </div>
      </div>
    </figure>
  );
}

export function AbResults({ ab }: { ab: AbData | null }) {
  if (!ab) {
    return (
      <Section title="A/B test">
        <p className="text-sm text-muted">No test yet. <Link href="/admin/template" className={linkCls}>Write a second version</Link> and turn the test on to compare them.</p>
      </Section>
    );
  }
  const v = verdict(ab);
  const { A, B } = ab;
  const rows: { label: string; a: string; b: string; diff?: string; note?: string }[] = [
    { label: 'Sent', a: `${A.sent}`, b: `${B.sent}` },
    { label: 'Delivered', a: `${A.delivered}`, b: `${B.delivered}`, note: 'sent minus bounced' },
    { label: 'Reply rate', a: `${pct(A.replyRate)} (${A.replied})`, b: `${pct(B.replyRate)} (${B.replied})`, diff: points(ab.diff), note: 'of delivered' },
    { label: 'Interested rate', a: `${pct(A.interestedRate)} (${A.interested})`, b: `${pct(B.interestedRate)} (${B.interested})`, diff: points(B.interestedRate - A.interestedRate), note: 'replies marked Interested or Confirmed' },
    { label: 'Typical time to reply', a: hours(A.medianReplyHours), b: hours(B.medianReplyHours), note: 'median' },
    { label: 'Opt-out rate', a: `${pct(A.optOutRate)} (${A.optedOut})`, b: `${pct(B.optOutRate)} (${B.optedOut})`, diff: points(B.optOutRate - A.optOutRate), note: 'of delivered' },
    { label: 'Bounce rate', a: `${pct(A.bounceRate)} (${A.bounced})`, b: `${pct(B.bounceRate)} (${B.bounced})`, diff: points(B.bounceRate - A.bounceRate), note: 'the list, not the wording' },
  ];
  return (
    <Section
      title="A/B test"
      aside={`${ab.running ? `Running, ${ab.percentB}% get B` : 'Off'}${ab.startedAt ? `. Counting since ${new Date(ab.startedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''}`}
    >
      <div className="space-y-6">
        <div className="max-w-3xl">
          <p className="font-display text-3xl font-medium tracking-[-0.02em]">{v.head}</p>
          <p className="mt-1 text-sm">{v.detail}</p>
          {ab.stillWaiting > 0 && <p className="mt-1 text-sm text-muted">{plural(ab.stillWaiting, 'email')} went out in the last 3 days and may still get a reply, so expect these numbers to move.</p>}
        </div>
        {A.delivered + B.delivered > 0 && <RangeChart A={A} B={B} />}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-line">
              <tr>
                <th className={thCls} />
                {(['A', 'B'] as const).map((k) => (
                  <th key={k} className={`${thCls} max-w-56 !whitespace-normal align-top`}>
                    <span className="flex items-center gap-1.5 text-ink"><span aria-hidden className={`size-2 rounded-full ${k === 'A' ? 'bg-va' : 'bg-vb'}`} />Version {k}</span>
                    <span className="font-normal">{ab.subjects[k]}</span>
                  </th>
                ))}
                <th className={`${thCls} align-top`}>B against A</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className={tdCls}>{r.label}{r.note && <span className="ml-1.5 text-xs text-muted">{r.note}</span>}</td>
                  <td className={`${tdCls} tabular-nums`}>{r.a}</td>
                  <td className={`${tdCls} tabular-nums`}>{r.b}</td>
                  <td className={`${tdCls} tabular-nums`}>{r.diff ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {ab.bySender.length > 1 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">Replies by sender</summary>
            <p className="my-2 max-w-2xl text-muted">If one person&apos;s contacts drive the whole result, the wording may not be the reason.</p>
            <table>
              <thead className="border-b border-line"><tr>{['Sender', 'Version A', 'Version B'].map((h) => <th key={h} className={thCls}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {ab.bySender.map((s) => (
                  <tr key={s.sender}>
                    <td className={tdCls}><Person name={s.sender} /></td>
                    <td className={`${tdCls} tabular-nums`}>{s.A.replied} of {s.A.delivered}</td>
                    <td className={`${tdCls} tabular-nums`}>{s.B.replied} of {s.B.delivered}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        )}
      </div>
    </Section>
  );
}
