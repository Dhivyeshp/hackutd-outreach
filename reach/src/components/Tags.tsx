'use client';

import { useEffect, useRef, useState } from 'react';
import { createTag, onOpenTags, putTag, tagsOn, useTags, type Tag, type Tagging, type Target } from '@/lib/tags';
import { Glyph } from './Glyph';

/** Soft background, readable text, and the solid dot, in the order new tags take them. */
export const COLOURS = [
  { bg: '#fde2ea', ink: '#97003a', dot: '#ff005e', name: 'Pink' },
  { bg: '#e8dcff', ink: '#4a0fb0', dot: '#6c17fe', name: 'Purple' },
  { bg: '#ffe8cc', ink: '#7a3d00', dot: '#ff8a1b', name: 'Orange' },
  { bg: '#d5f2e0', ink: '#0d5530', dot: '#1f9d5b', name: 'Green' },
  { bg: '#d8e8fd', ink: '#12427f', dot: '#2f7de1', name: 'Blue' },
  { bg: '#fdf0b8', ink: '#5f4a00', dot: '#d9aa00', name: 'Yellow' },
  { bg: '#cdf0f0', ink: '#0b5051', dot: '#119da0', name: 'Teal' },
  { bg: '#e4e4e8', ink: '#3a3a42', dot: '#777783', name: 'Grey' },
];
export const Dot = ({ color }: { color: number }) => <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: COLOURS[color]?.dot }} />;

export const Chip = ({ tag }: { tag: Tag }) => <span className="mr-1.5 inline-block max-w-40 truncate rounded-[4px] px-1.5 py-0.5 align-middle text-xs font-medium" style={{ background: COLOURS[tag.color]?.bg, color: COLOURS[tag.color]?.ink }}>{tag.name}</span>;

/** The tags on one email or contact, for a row in a list. */
export function Chips({ to }: { to: Target }) {
  return tagsOn(useTags(), to).map((t) => <Chip key={t.id} tag={t} />);
}

/** The tags under a title, each with a way to take it off, and a button to add more. */
export function TagBar({ what, onOpen }: { what: Tagging; onOpen: () => void }) {
  const all = useTags();
  const [error, setError] = useState('');
  if (!all) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {tagsOn(all, what.to).map((t) => (
        <span key={t.id} className="inline-flex items-center rounded-[4px] pl-2 text-xs font-medium" style={{ background: COLOURS[t.color]?.bg, color: COLOURS[t.color]?.ink }}>
          {t.name}
          <button type="button" aria-label={`Remove tag ${t.name}`} onClick={() => putTag(what.to, t.id, false).then(() => setError(''), (e: Error) => setError(e.message))} className="px-1.5 py-1 opacity-60 hover:opacity-100">✕</button>
        </span>
      ))}
      <button type="button" title="Tag (L)" onClick={onOpen} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-xs text-[#55555c] hover:bg-wash hover:text-ink [&_svg]:size-3.5"><Glyph name="tag" />Tag</button>
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </div>
  );
}

/** One picker for the whole app, opened with L or a Tag button. */
export function TagPicker() {
  const all = useTags();
  const dialog = useRef<HTMLDialogElement>(null);
  const [what, setWhat] = useState<Tagging | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(
    () =>
      onOpenTags((w) => {
        if (document.querySelector('dialog[open]')) return;
        setWhat(w);
        setQ('');
        setActive(0);
        setError('');
        dialog.current?.showModal();
      }),
    [],
  );
  const name = q.trim().replace(/\s+/g, ' ');
  const found = (all?.labels ?? []).filter((l) => l.name.toLowerCase().includes(name.toLowerCase()));
  const canCreate = !!all && !!name && !all.labels.some((l) => l.name.toLowerCase() === name.toLowerCase());
  const on = what ? tagsOn(all, what.to).map((t) => t.id) : [];
  const count = found.length + (canCreate ? 1 : 0);
  const at = Math.min(active, Math.max(count - 1, 0));

  async function pick(i: number) {
    if (!what || busy) return;
    const tag = found[i];
    setError('');
    if (!tag && !canCreate) return;
    setBusy(!tag);
    try {
      if (tag) await putTag(what.to, tag.id, !on.includes(tag.id));
      else {
        const id = await createTag(name);
        await putTag(what.to, id, true);
        setQ('');
        setActive(0);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-label="Tags" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="palette mx-auto mt-[14dvh] w-[min(24rem,calc(100vw-2rem))] rounded-xl bg-white p-0 text-ink shadow-2xl backdrop:bg-black/30">
      {what && (
        <>
          <p className="truncate px-5 pt-4 text-sm text-muted">{what.title}</p>
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="tag-list"
            aria-activedescendant={count ? `tag-${at}` : undefined}
            aria-label="Find or create a tag"
            placeholder="Find or create a tag"
            maxLength={30}
            className="w-full border-b border-line px-5 pb-3 pt-1.5 text-base !outline-none placeholder:text-[#767676]"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (count) setActive((at + (e.key === 'ArrowDown' ? 1 : count - 1)) % count);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                void pick(at);
              }
            }}
          />
          <ul role="listbox" id="tag-list" aria-label="Tags" aria-multiselectable className="max-h-[45dvh] overflow-y-auto py-2 text-sm">
            {found.map((t, i) => (
              <li key={t.id} id={`tag-${i}`} role="option" aria-selected={on.includes(t.id)} onMouseMove={() => i !== at && setActive(i)} onClick={() => void pick(i)} className={`flex cursor-pointer items-center gap-3 px-5 py-2 ${i === at ? 'bg-[#f3f3f5]' : ''}`}>
                <Dot color={t.color} />
                <span className="min-w-0 flex-1 truncate">{t.name}</span>
                {on.includes(t.id) && <Glyph name="approve" />}
              </li>
            ))}
            {canCreate && (
              <li id={`tag-${found.length}`} role="option" aria-selected={false} onMouseMove={() => found.length !== at && setActive(found.length)} onClick={() => void pick(found.length)} className={`flex cursor-pointer items-center gap-3 px-5 py-2 ${found.length === at ? 'bg-[#f3f3f5]' : ''}`}>
                <span aria-hidden className="w-2.5 text-center text-base leading-none">+</span>Create &quot;{name}&quot;
              </li>
            )}
            {!count && <li className="px-5 py-2 text-muted">{all ? 'No tags yet. Type a name to make the first one.' : "Tags can't be reached right now."}</li>}
          </ul>
          <div className="flex items-center justify-between gap-4 border-t border-line px-5 py-3 text-xs text-muted">
            {error ? <span role="alert" className="text-red-700">{error}</span> : <span>{'contactId' in what.to ? 'The team sees this tag on them.' : 'Only you see tags on your own mail. Everyone sees the list of tags.'}</span>}
            <button type="button" onClick={() => dialog.current?.close()} className="shrink-0 rounded-full bg-ink px-4 py-1.5 text-sm font-medium text-white">Done</button>
          </div>
        </>
      )}
    </dialog>
  );
}
