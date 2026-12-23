import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** A titled block of the page. No boxes inside boxes. */
export function Section({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {title && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-xl font-bold">{title}</h2>
          {aside && <div className="text-sm text-muted">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-[#3a3a3a]',
  secondary: 'border border-line bg-white text-ink hover:bg-wash',
  danger: 'border border-line bg-white text-red-700 hover:border-red-300 hover:bg-red-50',
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-9 items-center justify-center whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition duration-150 enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${variants[variant]} ${className}`}
    />
  );
}

/** A row of plain numbers. */
export function Figures({ items }: { items: { label: string; value: ReactNode; hint?: string }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-12 gap-y-5">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-sm text-muted">{i.label}</dt>
          <dd className="mt-0.5 font-display text-4xl font-medium tracking-[-0.04em]">{typeof i.value === 'number' ? i.value.toLocaleString() : i.value}</dd>
          {i.hint && <dd className="text-xs text-muted">{i.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

const tags = {
  green: 'bg-[#dbeddb] text-[#1c3829]',
  amber: 'bg-[#fdecc8] text-[#402c1b]',
  red: 'bg-[#ffe2dd] text-[#5d1715]',
  slate: 'bg-[#e9e8e4] text-[#45433e]',
  blue: 'bg-[#d3e5ef] text-[#183347]',
};
export type Tone = keyof typeof tags;
export const tagCls = (tone: Tone) => `rounded px-1.5 py-0.5 text-[13px] ${tags[tone]}`;

/** Status as a soft coloured tag. */
export function Status({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap ${tagCls(tone)}`}>{children}</span>;
}

const FACES = ['bg-[#cfe3d6] text-[#1c3829]', 'bg-[#fadec9] text-[#49290e]', 'bg-[#d3e5ef] text-[#183347]', 'bg-[#e8deee] text-[#412454]', 'bg-[#f5e0e9] text-[#4c2337]'];

/** Initials in a circle. The colour is picked from the name, so a person looks the same everywhere. */
export function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  const hash = [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  const initials = name.split(/[\s.@]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full font-semibold ${small ? 'size-5 text-[9px]' : 'size-7 text-[11px]'} ${FACES[hash % FACES.length]}`}>
      {initials}
    </span>
  );
}

export function Person({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <Avatar name={name} small />
      {name}
    </span>
  );
}

/** The HackUTD comet while a page loads. It waits a moment, so fast loads never flash it. */
export function Loading({ what }: { what: string }) {
  return (
    <div role="status" className="grid place-items-center py-[22vh]">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
      <img src="/brand/logomark.svg" alt="" width={44} height={54} className="comet-loop" />
      <span className="sr-only">Loading {what}</span>
    </div>
  );
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green'; children: ReactNode }) {
  const cls = {
    amber: 'bg-[#fbf3db]',
    red: 'bg-[#fdebec] text-[#5d1715]',
    green: 'bg-[#edf3ec]',
  }[tone];
  return (
    <div role={tone === 'red' ? 'alert' : 'status'} className={`rounded-md px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

/** Text tabs with an underline, used for filters and version switches. */
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto border-b border-line">
      {items.map((i) => (
        <button
          key={i.value}
          type="button"
          role="tab"
          aria-selected={value === i.value}
          onClick={() => onChange(i.value)}
          className={`-mb-px whitespace-nowrap border-b-2 pb-2 text-sm ${value === i.value ? 'border-scarlet font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`}
        >
          {i.label}
          {i.count !== undefined && <span className="ml-1.5 tabular-nums text-muted">{i.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}

export const inputCls = 'h-9 w-full rounded-md border border-line bg-white px-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-scarlet';
export const areaCls = 'w-full rounded-md border border-line bg-white p-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-scarlet';
export const thCls = 'whitespace-nowrap py-2 pr-5 text-left text-xs font-medium text-muted';
export const tdCls = 'py-2.5 pr-5 align-top';
export const linkCls = 'font-medium underline decoration-scarlet decoration-2 underline-offset-4 hover:bg-blush';

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
/** "3 min ago", "2 days ago". */
export function ago(d: string | Date | null): string {
  if (!d) return 'never';
  const min = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${plural(Math.round(min / 60), 'hour')} ago`;
  return `${Math.round(min / 1440)} days ago`;
}
