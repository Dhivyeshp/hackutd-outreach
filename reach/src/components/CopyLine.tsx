'use client';

import { useState, type ReactNode, type Ref } from 'react';
import { NO_COPIES, readAddresses, type Copies } from '@/lib/copies';
import { draftOf, saveDraft } from '@/lib/outbox';
import type { Person } from '@/lib/suggest';
import { AddressInput } from './AddressInput';
import { plural } from './ui';

const kept = (key: string): Copies => {
  try {
    return { ...NO_COPIES, ...(JSON.parse(draftOf(`${key}.copies`) || '{}') as Partial<Copies>) };
  } catch {
    return NO_COPIES;
  }
};

/** Cc and Bcc of the reply being written, kept with its draft. `others` are the people on the email it answers. */
export function useCopies(key: string, others: readonly string[]) {
  const [copies, setCopies] = useState(() => kept(key));
  const [shown, setShown] = useState({ cc: false, bcc: false });
  const [bad, setBad] = useState({ cc: '', bcc: '' });
  const set = (next: Copies) => {
    setCopies(next);
    saveDraft(`${key}.copies`, next.cc.length || next.bcc.length ? JSON.stringify(next) : '');
  };
  return {
    copies, set, shown, setShown, bad, setBad,
    missing: others.filter((a) => !copies.cc.includes(a) && !copies.bcc.includes(a)),
    everyone: () => set({ cc: [...new Set([...copies.cc, ...others.filter((a) => !copies.bcc.includes(a))])], bcc: copies.bcc }),
    /** Something typed there isn't an address, so sending now would leave that person out. */
    unfinished: !!(bad.cc || bad.bcc),
    reload: () => {
      setCopies(kept(key));
      setShown({ cc: false, bcc: false });
      setBad({ cc: '', bcc: '' });
    },
  };
}
export type CopyState = ReturnType<typeof useCopies>;

const showing = (s: CopyState, f: 'cc' | 'bcc') => s.shown[f] || s.copies[f].length > 0 || !!s.bad[f];
export const CopyButtons = ({ state: s }: { state: CopyState }) =>
  (['cc', 'bcc'] as const).filter((f) => !showing(s, f)).map((f) => (
    <button key={f} type="button" className="text-muted hover:text-ink hover:underline" onClick={() => s.setShown({ ...s.shown, [f]: true })}>{f === 'cc' ? 'Cc' : 'Bcc'}</button>
  ));
export const CopyRows = ({ state: s, wide }: { state: CopyState; wide?: boolean }) => (['cc', 'bcc'] as const).filter((f) => showing(s, f)).map((f) => <Row key={f} field={f} state={s} wide={wide} />);

/** The top of the reply box: who it goes to, Reply all, Cc and Bcc. */
export function CopyLine({ to, state: s }: { to: string; state: CopyState }) {
  return (
    <div className="px-5 pt-4 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="min-w-0 flex-1 break-words text-muted">Reply to <span className="text-ink">{to}</span>{s.missing.length > 0 && <span title={s.missing.join(', ')}>. {plural(s.missing.length, 'other person', 'other people')} on this email won&apos;t get it.</span>}</p>
        {s.missing.length > 0 && <button type="button" className="font-semibold hover:underline" onClick={s.everyone}>Reply all</button>}
        <CopyButtons state={s} />
      </div>
      <CopyRows state={s} />
      {(s.copies.cc.length > 0 || s.copies.bcc.length > 0) && <p className="pt-2 text-xs text-muted">The email you&apos;re answering goes along under yours, so everyone here can read it.</p>}
    </div>
  );
}

const Row = ({ field, state: s, wide }: { field: 'cc' | 'bcc'; state: CopyState; wide?: boolean }) => (
  <AddressRow
    id={`copy-${field}`}
    name={field === 'cc' ? 'Cc' : 'Bcc'}
    wide={wide}
    list={s.copies[field]}
    left={s.bad[field]}
    not={[...s.copies.cc, ...s.copies.bcc]}
    autoFocus={s.shown[field] && !s.copies[field].length}
    onList={(list) => s.set({ ...s.copies, [field]: list })}
    onLeft={(left) => s.setBad({ ...s.bad, [field]: left })}
    className="mt-2 border-t border-line pt-2"
  />
);

interface AddressRowProps {
  id: string;
  name: string;
  wide?: boolean;
  list: readonly string[];
  /** Something typed that isn't an address yet. */
  left: string;
  not?: readonly string[];
  autoFocus?: boolean;
  placeholder?: string;
  onList: (list: string[]) => void;
  onLeft: (left: string) => void;
  onPick?: (p: Person) => void;
  className?: string;
  children?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}
/** One line of addresses: each a chip once it is whole, with a field to type the next. */
export function AddressRow({ id, name, wide, list, left, not = list, autoFocus, placeholder = 'Email address', onList, onLeft, onPick, className = '', children, ref }: AddressRowProps) {
  const [text, setText] = useState(left);
  function take(value: string) {
    const { found, left } = readAddresses(value);
    if (found.length) onList([...new Set([...list, ...found])]);
    setText(left);
    onLeft(left);
  }
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={id} className={`${wide ? 'mr-0.5 w-14' : 'w-8'} text-muted`}>{name}</label>
        {list.map((a) => (
          <span key={a} className="flex max-w-full items-center gap-1.5 rounded-full bg-wash py-0.5 pl-3 pr-2">
            <span className="truncate">{a}</span>
            <button type="button" aria-label={`Remove ${a}`} className="text-muted hover:text-ink" onClick={() => onList(list.filter((x) => x !== a))}>×</button>
          </span>
        ))}
        <AddressInput
          ref={ref}
          id={id}
          not={not}
          // Moving on right away would leave the field with what was typed so far still in it.
          onPick={(p) => { take(p.email); if (onPick) requestAnimationFrame(() => onPick(p)); }}
          autoFocus={autoFocus}
          aria-invalid={!!left}
          placeholder={list.length ? '' : placeholder}
          value={text}
          onType={(v) => (/[,;\n]/.test(v) ? take(v) : setText(v))}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text/plain');
            if (!pasted.includes('@') || text) return;
            e.preventDefault();
            take(pasted);
          }}
          onBlur={() => take(text)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' && text.trim()) {
              e.preventDefault();
              take(text);
            }
            if (e.key === 'Backspace' && !text && list.length) onList(list.slice(0, -1));
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
        />
        {children}
      </div>
      {left && <p role="alert" className="pt-1 text-red-700">&quot;{left}&quot; isn&apos;t an email address. Fix or remove it to send.</p>}
    </div>
  );
}
