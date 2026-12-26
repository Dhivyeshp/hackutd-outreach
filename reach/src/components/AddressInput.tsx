'use client';

import { useEffect, useState, type InputHTMLAttributes, type Ref } from 'react';
import { api } from '@/lib/client-api';
import { draftOf, saveDraft } from '@/lib/outbox';
import { matching, type Person } from '@/lib/suggest';

const KEEP_MS = 60 * 60_000;
let asking: Promise<Person[]> | null = null;
/** Teammates and people from your recent email, read once an hour and kept only in this window. */
function knownPeople(): Promise<Person[]> {
  try {
    const had = JSON.parse(draftOf('people') || 'null') as { at: number; people: Person[] } | null;
    if (had && Date.now() - had.at < KEEP_MS) return Promise.resolve(had.people);
  } catch {
    /* ask again */
  }
  return (asking ??= api<{ people: Person[] }>('/api/mail/people')
    .then(({ people }) => {
      saveDraft('people', JSON.stringify({ at: Date.now(), people }));
      return people;
    })
    .finally(() => (asking = null)));
}

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  ref?: Ref<HTMLInputElement>;
  id: string;
  value: string;
  onType: (text: string) => void;
  onPick: (p: Person) => void;
  /** Already on the email, so not offered again. */
  not?: readonly string[];
}

/** An address field that suggests people as you type. */
export function AddressInput({ id, value, onType, onPick, not = [], onKeyDown, onBlur, onFocus, ...rest }: Props) {
  const [known, setKnown] = useState<Person[]>([]);
  const [contacts, setContacts] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const query = value.trim();
  useEffect(() => {
    if (query.length < 2) return;
    let stale = false;
    const t = setTimeout(() => {
      // Only a help with typing, so a failure stays quiet.
      api<{ people: Person[] }>(`/api/mail/people?q=${encodeURIComponent(query)}`).then((d) => !stale && setContacts(d.people), () => {});
    }, 150);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);
  // What came back for the last few letters may not fit the newest one.
  const fits = contacts.filter((c) => `${c.name} ${c.org ?? ''} ${c.email}`.toLowerCase().includes(query.toLowerCase()));
  const options = open ? matching(known, query.length < 2 ? [] : fits, query, not) : [];
  const at = Math.min(active, Math.max(options.length - 1, 0));
  const choose = (p: Person) => {
    setOpen(false);
    onPick(p);
  };
  return (
    <span className="relative flex min-w-40 flex-1">
      <input
        {...rest}
        id={id}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={`${id}-people`}
        aria-activedescendant={options[at] && `${id}-${at}`}
        aria-autocomplete="list"
        autoComplete="off"
        className="w-full min-w-0 bg-transparent py-0.5 !outline-none placeholder:text-[#767676]"
        value={value}
        onChange={(e) => { onType(e.target.value); setOpen(true); setActive(0); }}
        onFocus={(e) => { knownPeople().then(setKnown, () => {}); onFocus?.(e); }}
        onBlur={(e) => { setOpen(false); onBlur?.(e); }}
        onKeyDown={(e) => {
          if (options.length && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              return setActive((at + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
            }
            if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
              e.preventDefault();
              return choose(options[at]);
            }
            // Closes the list, not the window around it.
            if (e.key === 'Escape') {
              e.stopPropagation();
              return setOpen(false);
            }
          }
          onKeyDown?.(e);
        }}
      />
      {options.length > 0 && (
        <ul role="listbox" id={`${id}-people`} aria-label="Suggestions" className="suggest absolute left-0 top-full z-20 mt-1 w-[min(26rem,75vw)] rounded-lg border border-line bg-white py-1 shadow-lg">
          {options.map((p, i) => (
            <li key={p.email} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); choose(p); }} className={`flex cursor-pointer items-center gap-3 px-3 py-1.5 ${i === at ? 'bg-[#f3f3f5]' : ''}`}>
              <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-blush text-[13px] font-semibold uppercase">{(p.name || p.email)[0]}</span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.name || p.email}{p.org && p.org !== p.name && <span className="font-normal text-muted">, {p.org}</span>}</span>
                {p.name && <span className="block truncate text-xs text-muted">{p.email}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
