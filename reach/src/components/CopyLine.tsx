'use client';

import { useState } from 'react';
import { NO_COPIES, readAddresses, type Copies } from '@/lib/copies';
import { draftOf, saveDraft } from '@/lib/outbox';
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

/** The top of the reply box: who it goes to, Reply all, Cc and Bcc. */
export function CopyLine({ to, state: s }: { to: string; state: CopyState }) {
  const rows = (['cc', 'bcc'] as const).filter((f) => s.shown[f] || s.copies[f].length || s.bad[f]);
  const small = 'text-muted hover:text-ink hover:underline';
  return (
    <div className="px-5 pt-4 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="min-w-0 flex-1 break-words text-muted">Reply to <span className="text-ink">{to}</span>{s.missing.length > 0 && <span title={s.missing.join(', ')}>. {plural(s.missing.length, 'other person', 'other people')} on this email won&apos;t get it.</span>}</p>
        {s.missing.length > 0 && <button type="button" className="font-semibold hover:underline" onClick={s.everyone}>Reply all</button>}
        {(['cc', 'bcc'] as const).filter((f) => !rows.includes(f)).map((f) => (
          <button key={f} type="button" className={small} onClick={() => s.setShown({ ...s.shown, [f]: true })}>{f === 'cc' ? 'Cc' : 'Bcc'}</button>
        ))}
      </div>
      {rows.map((f) => <Row key={f} field={f} state={s} />)}
    </div>
  );
}

function Row({ field, state: s }: { field: 'cc' | 'bcc'; state: CopyState }) {
  const name = field === 'cc' ? 'Cc' : 'Bcc';
  const list = s.copies[field];
  const [text, setText] = useState(s.bad[field]);
  function take(value: string) {
    const { found, left } = readAddresses(value);
    if (found.length) s.set({ ...s.copies, [field]: [...new Set([...list, ...found])] });
    setText(left);
    s.setBad({ ...s.bad, [field]: left });
  }
  return (
    <div className="mt-2 border-t border-line pt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <label htmlFor={`copy-${field}`} className="w-8 text-muted">{name}</label>
        {list.map((a) => (
          <span key={a} className="flex max-w-full items-center gap-1.5 rounded-full bg-wash py-0.5 pl-3 pr-2">
            <span className="truncate">{a}</span>
            <button type="button" aria-label={`Remove ${a}`} className="text-muted hover:text-ink" onClick={() => s.set({ ...s.copies, [field]: list.filter((x) => x !== a) })}>×</button>
          </span>
        ))}
        <input
          id={`copy-${field}`}
          autoComplete="off"
          autoFocus={s.shown[field] && !list.length}
          aria-invalid={!!s.bad[field]}
          className="min-w-40 flex-1 bg-transparent py-0.5 !outline-none placeholder:text-[#767676]"
          placeholder={list.length ? '' : 'Email address'}
          value={text}
          onChange={(e) => (/[,;\n]/.test(e.target.value) ? take(e.target.value) : setText(e.target.value))}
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
            if (e.key === 'Backspace' && !text && list.length) s.set({ ...s.copies, [field]: list.slice(0, -1) });
            if (e.key === 'Escape') e.currentTarget.blur();
          }}
        />
      </div>
      {s.bad[field] && <p role="alert" className="pt-1 text-red-700">&quot;{s.bad[field]}&quot; isn&apos;t an email address. Fix or remove it to send.</p>}
    </div>
  );
}
