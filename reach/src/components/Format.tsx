'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { Glyph } from './Glyph';
import { pick, rangeIn } from './LetterBox';
import { inputCls } from './ui';

const TOOLS = [
  { name: 'Bold', title: 'Bold (Cmd/Ctrl+B)', show: <b>B</b>, command: 'bold' },
  { name: 'Italic', title: 'Italic (Cmd/Ctrl+I)', show: <i className="font-serif">I</i>, command: 'italic' },
  { name: 'Bulleted list', title: 'Bulleted list', show: <Glyph name="bullets" />, command: 'insertUnorderedList' },
] as const;
const btn = 'grid size-9 place-items-center rounded-full text-[15px] hover:bg-wash aria-pressed:bg-blush aria-pressed:text-[#b80045]';

const linkAt = (range: Range | null) => {
  const at = range?.commonAncestorContainer;
  return (at instanceof Element ? at : at?.parentElement)?.closest('a') ?? null;
};
/** An address that can be opened, or null. */
function address(typed: string): string | null {
  const s = typed.trim();
  const url = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  return URL.canParse(url) && /^https?:\/\/[^\s/@]+\.[^\s/@]+/i.test(url) ? url : null;
}

/** Bold, italic, a list or a link for the picked words. The buttons show what the words have already. */
export function Format({ box }: { box: RefObject<HTMLDivElement | null> }) {
  const [on, setOn] = useState('');
  const [link, setLink] = useState<{ range: Range; old: HTMLAnchorElement | null; needsWords: boolean } | null>(null);
  const [url, setUrl] = useState('');
  const [words, setWords] = useState('');
  const [wrong, setWrong] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  const look = () => {
    const range = rangeIn(box.current);
    if (range) setOn([...TOOLS.filter((t) => document.queryCommandState(t.command)).map((t) => t.name), ...(linkAt(range) ? ['Link'] : [])].join());
  };
  useEffect(() => {
    // Turning bold on moves nothing, so the keys and the typing count as well.
    const all = ['selectionchange', 'input', 'keyup'];
    all.forEach((e) => document.addEventListener(e, look));
    return () => all.forEach((e) => document.removeEventListener(e, look));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reads the box
  }, [box]);
  useEffect(() => {
    if (!link) return;
    const away = (e: PointerEvent) => panel.current?.parentElement?.contains(e.target as Node) || setLink(null);
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [link]);

  function openLink() {
    if (link) return setLink(null);
    box.current?.focus();
    const range = rangeIn(box.current)?.cloneRange();
    if (!range) return;
    const old = linkAt(range);
    const picked = range.toString().trim();
    setUrl(old?.getAttribute('href') ?? (/^https?:\/\/\S+$/.test(picked) ? picked : ''));
    setWords('');
    setWrong(false);
    setLink({ range, old, needsWords: !old && !picked });
  }
  /** Back to the words it is for, so undo and everything else work as if it was typed. */
  function back() {
    const { range, old } = link!;
    box.current?.focus();
    if (old) range.selectNodeContents(old);
    pick(range);
    setLink(null);
  }
  function save() {
    const to = address(url);
    if (!to) return setWrong(true);
    back();
    if (!link!.needsWords) return void document.execCommand('createLink', false, to);
    const a = document.createElement('a');
    a.href = to;
    a.textContent = words.trim() || to.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    document.execCommand('insertHTML', false, a.outerHTML);
  }
  function remove() {
    back();
    document.execCommand('unlink');
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter') return save();
    back();
  };
  return (
    <span role="group" aria-label="Formatting" className="relative flex">
      {TOOLS.map((t) => (
        <button
          key={t.name}
          type="button"
          aria-label={t.name}
          aria-pressed={on.split(',').includes(t.name)}
          title={t.title}
          className={btn}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (!rangeIn(box.current) || document.activeElement !== box.current) box.current?.focus();
            document.execCommand(t.command);
            look();
          }}
        >
          {t.show}
        </button>
      ))}
      <button type="button" aria-label="Link" aria-pressed={on.split(',').includes('Link')} aria-expanded={!!link} title="Link" className={btn} onMouseDown={(e) => e.preventDefault()} onClick={openLink}><Glyph name="link" /></button>
      {link && (
        <div ref={panel} role="dialog" aria-label="Link" onKeyDown={keys} className="absolute bottom-full left-0 z-20 mb-2 flex w-72 flex-col gap-2 rounded-xl bg-white p-3 text-sm shadow-[0_8px_30px_-6px_rgb(0_0_0/0.3)] ring-1 ring-black/10">
          {link.needsWords && <input aria-label="Words to show" placeholder="Words to show" className={inputCls} value={words} onChange={(e) => setWords(e.target.value)} />}
          <input autoFocus aria-label="Web address" placeholder="hackutd.co/sponsor" autoComplete="off" spellCheck={false} aria-invalid={wrong} className={inputCls} value={url} onChange={(e) => { setUrl(e.target.value); setWrong(false); }} />
          {wrong && <p role="alert" className="text-[#b80045]">That isn&apos;t a web address.</p>}
          <span className="flex items-center gap-4">
            <button type="button" className="rounded-full bg-ink px-4 py-1.5 font-medium text-white" onClick={save}>{link.old ? 'Change link' : 'Add link'}</button>
            {link.old && <button type="button" className="text-muted hover:text-ink hover:underline" onClick={remove}>Remove link</button>}
          </span>
        </div>
      )}
    </span>
  );
}
