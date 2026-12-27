'use client';

import type { KeyboardEvent, RefObject } from 'react';
import { Glyph } from './Glyph';

/** Typed in rather than set, so undo still works and the box saves its draft as usual. */
function type(box: HTMLTextAreaElement, text: string, from: number, to: number) {
  box.setSelectionRange(from, to);
  document.execCommand('insertText', false, text);
}
function wrap(box: HTMLTextAreaElement, sign: string) {
  const picked = box.value.slice(box.selectionStart, box.selectionEnd);
  // Spaces at the ends stay outside, or the mark wouldn't count.
  const from = box.selectionStart + (picked.length - picked.trimStart().length);
  const words = picked.trim();
  const { value } = box;
  if (words && value[from - 1] === sign && value[from + words.length] === sign) {
    type(box, words, from - 1, from + words.length + 1);
    return box.setSelectionRange(from - 1, from - 1 + words.length);
  }
  type(box, `${sign}${words}${sign}`, from, from + words.length);
  box.setSelectionRange(from + 1, from + 1 + words.length);
}
function link(box: HTMLTextAreaElement) {
  const { selectionStart: at, selectionEnd: end } = box;
  const words = box.value.slice(at, end).trim();
  const url = /^https?:\/\/\S+$/.test(words);
  type(box, url ? `[words](${words})` : `[${words || 'words'}](https://)`, at, end);
  // On to the part that is still missing.
  if (url) box.setSelectionRange(at + 1, at + 6);
  else box.setSelectionRange(box.selectionEnd - 9, box.selectionEnd - 1);
}
function bullets(box: HTMLTextAreaElement) {
  const from = box.value.lastIndexOf('\n', box.selectionStart - 1) + 1;
  const next = box.value.indexOf('\n', box.selectionEnd);
  const to = next < 0 ? box.value.length : next;
  const lines = box.value.slice(from, to).split('\n');
  const all = lines.every((l) => l.startsWith('- '));
  type(box, lines.map((l) => (all ? l.slice(2) : l.startsWith('- ') ? l : `- ${l}`)).join('\n'), from, to);
}

/** Enter in a list starts the next item, and on an empty one ends the list. */
function nextItem(box: HTMLTextAreaElement): boolean {
  const { value, selectionStart: at } = box;
  const from = value.lastIndexOf('\n', at - 1) + 1;
  if (at !== box.selectionEnd || at < from + 2 || !value.startsWith('- ', from)) return false;
  if (value.slice(from, at) === '- ') type(box, '', from, at);
  else type(box, '\n- ', at, at);
  return true;
}
/** Cmd or Ctrl with B or I, and Enter in a list. True when it was one of them. */
export function formatKey(e: KeyboardEvent<HTMLTextAreaElement>): boolean {
  if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.nativeEvent.isComposing && nextItem(e.currentTarget)) {
    e.preventDefault();
    return true;
  }
  if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return false;
  const sign = { b: '*', i: '_' }[e.key.toLowerCase()];
  if (!sign) return false;
  e.preventDefault();
  wrap(e.currentTarget, sign);
  return true;
}

const TOOLS = [
  { name: 'Bold', how: '*like this*', show: <b>B</b>, run: (b: HTMLTextAreaElement) => wrap(b, '*') },
  { name: 'Italic', how: '_like this_', show: <i className="font-serif">I</i>, run: (b: HTMLTextAreaElement) => wrap(b, '_') },
  { name: 'Link', how: '[words](address)', show: <Glyph name="link" />, run: link },
  { name: 'Bulleted list', how: 'lines that start with a dash', show: <Glyph name="bullets" />, run: bullets },
];
/** Marks the picked words in the box. They arrive as real formatting. */
export const Format = ({ box }: { box: RefObject<HTMLTextAreaElement | null> }) => (
  <span role="group" aria-label="Formatting" className="flex">
    {TOOLS.map((t) => (
      <button
        key={t.name}
        type="button"
        aria-label={t.name}
        title={`${t.name}: ${t.how}`}
        className="grid size-9 place-items-center rounded-full text-[15px] hover:bg-wash"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (!box.current) return;
          box.current.focus();
          t.run(box.current);
        }}
      >
        {t.show}
      </button>
    ))}
  </span>
);
