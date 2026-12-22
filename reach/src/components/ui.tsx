import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** A titled block of the page, separated by a rule. No boxes inside boxes. */
export function Section({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      {title && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line pb-2">
          <h2 className="font-semibold">{title}</h2>
          {aside && <div className="text-sm text-muted">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'danger';
const variants: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-dark',
  secondary: 'border border-line bg-white text-ink hover:bg-wash',
  danger: 'border border-line bg-white text-red-700 hover:border-red-300 hover:bg-red-50',
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-9 items-center justify-center whitespace-nowrap rounded px-3.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-45 ${variants[variant]} ${className}`}
    />
  );
}

/** A row of plain numbers. */
export function Figures({ items }: { items: { label: string; value: ReactNode; hint?: string }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-4">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-sm text-muted">{i.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{typeof i.value === 'number' ? i.value.toLocaleString() : i.value}</dd>
          {i.hint && <dd className="text-xs text-muted">{i.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}

const dots = { green: 'bg-emerald-600', amber: 'bg-amber-500', red: 'bg-red-600', slate: 'bg-zinc-400', blue: 'bg-sky-600' };
export type Tone = keyof typeof dots;

/** Status as a dot and a word. */
export function Status({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${dots[tone]}`} />
      {children}
    </span>
  );
}

export function Notice({ tone = 'amber', children }: { tone?: 'amber' | 'red' | 'green'; children: ReactNode }) {
  const cls = {
    amber: 'border-amber-300 bg-amber-50 text-amber-950',
    red: 'border-red-300 bg-red-50 text-red-900',
    green: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  }[tone];
  return (
    <div role={tone === 'red' ? 'alert' : 'status'} className={`rounded border px-3.5 py-2.5 text-sm ${cls}`}>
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
          className={`-mb-px whitespace-nowrap border-b-2 pb-2 text-sm ${value === i.value ? 'border-brand font-semibold text-ink' : 'border-transparent text-muted hover:text-ink'}`}
        >
          {i.label}
          {i.count !== undefined && <span className="ml-1.5 tabular-nums text-muted">{i.count.toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}

export const inputCls = 'h-9 w-full rounded border border-line bg-white px-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-brand';
export const areaCls = 'w-full rounded border border-line bg-white p-2.5 text-sm text-ink placeholder:text-zinc-400 focus:border-brand';
export const thCls = 'whitespace-nowrap py-2 pr-5 text-left text-xs font-medium text-muted';
export const tdCls = 'py-2 pr-5 align-top';
export const linkCls = 'font-medium text-brand underline underline-offset-2 hover:text-brand-dark';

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
