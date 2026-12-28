'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type RefObject } from 'react';
import { editorHtml, markedText } from '@/lib/letter';
import { say } from '@/lib/outbox';
import { linesOf, plainLines } from '@/lib/typed';

const MAX = 10_000;

/** The part of the page's selection that is in this box. */
export function rangeIn(box: HTMLElement | null): Range | null {
  const s = window.getSelection();
  const range = s?.rangeCount ? s.getRangeAt(0) : null;
  return box && range && box.contains(range.commonAncestorContainer) ? range : null;
}
export function pick(range: Range) {
  const s = window.getSelection();
  s?.removeAllRanges();
  s?.addRange(range);
}

/** "- " or "* " at the start of a line begins a list. Two steps, so one undo brings the dash back. */
function startsList(box: HTMLElement) {
  const at = rangeIn(box);
  if (!at?.collapsed) return;
  let block = at.startContainer;
  while (block !== box && !/^(DIV|LI|P)$/.test(block.nodeName)) block = block.parentNode!;
  if (block.nodeName === 'LI') return;
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(at.startContainer, at.startOffset);
  if (!/^[-*•][ \u00a0]$/.test(before.toString()) || before.cloneContents().querySelector('br, div')) return;
  pick(before);
  document.execCommand('delete');
  document.execCommand('insertUnorderedList');
}

/**
 * Where an email is written. It looks the way it will arrive: bold is bold. What it gives back is text with marks
 * (`src/lib/letter.ts`), which is also what drafts keep.
 */
export function LetterBox({ box, label, placeholder, value, onChange, onPaste, onKeyDown, className }: {
  box: RefObject<HTMLDivElement | null>;
  label: string;
  placeholder: string;
  value: string;
  onChange: (text: string) => void;
  onPaste: (e: ClipboardEvent) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  className: string;
}) {
  /** The text that is in the box right now. Anything else in `value` came from outside, like an AI draft. */
  const shown = useRef<string | null>(null);
  const caret = useRef<Range | null>(null);
  const [empty, setEmpty] = useState(!value);

  const put = (text: string) => {
    box.current!.innerHTML = text ? editorHtml(text) : '';
    shown.current = text;
    caret.current = null;
    setEmpty(!text);
  };
  useLayoutEffect(() => {
    if (value === shown.current) return;
    put(value);
    if (document.activeElement === box.current) toEnd();
  });
  useEffect(() => {
    document.execCommand('defaultParagraphSeparator', false, 'div');
    const moved = () => {
      const range = rangeIn(box.current);
      if (range && document.activeElement === box.current) caret.current = range.cloneRange();
    };
    document.addEventListener('selectionchange', moved);
    return () => document.removeEventListener('selectionchange', moved);
  }, [box]);
  // Chrome only offers this one natively, and it is the last word on what gets in.
  useEffect(() => {
    const el = box.current!;
    const before = (e: InputEvent) => {
      const adds = e.inputType.startsWith('insert') && !/Paragraph|LineBreak|List/.test(e.inputType);
      if ((e.inputType.startsWith('format') && !/^format(Bold|Italic|Remove)$/.test(e.inputType)) || (adds && !e.isComposing && (shown.current ?? '').length >= MAX)) e.preventDefault();
    };
    el.addEventListener('beforeinput', before);
    return () => el.removeEventListener('beforeinput', before);
  }, [box]);

  function toEnd() {
    const range = document.createRange();
    range.selectNodeContents(box.current!.lastElementChild ?? box.current!);
    range.collapse(false);
    pick(range);
  }
  function read(kind?: string) {
    const el = box.current!;
    const text = markedText(linesOf(el, true));
    // Dragged in from another page, with that page's looks.
    if (kind === 'insertFromDrop') put(text);
    shown.current = text;
    setEmpty(!text);
    onChange(text);
  }
  function paste(e: ClipboardEvent<HTMLDivElement>) {
    onPaste(e);
    if (e.defaultPrevented) return;
    e.preventDefault();
    const plain = e.clipboardData.getData('text/plain');
    const html = e.clipboardData.getData('text/html');
    // Cells of a sheet read better as the text they come with.
    const page = html && !(plain && /<table/i.test(html)) ? linesOf(new DOMParser().parseFromString(html, 'text/html').body, false) : [];
    const lines = page.some((l) => l.runs.length) ? page : plainLines(plain);
    const text = markedText(lines);
    if (!text) return;
    if (text.length + (shown.current ?? '').length > MAX) return say(`An email can be up to ${MAX.toLocaleString('en-US')} characters. Attach the rest as a file.`, { tone: 'red' });
    const what = editorHtml(text);
    document.execCommand('insertHTML', false, lines.length === 1 && !lines[0].bullet ? what.slice(5, -6) : what);
  }
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const cmd = (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
    const style = cmd ? { b: 'bold', i: 'italic' }[e.key.toLowerCase()] : undefined;
    if (style) {
      e.preventDefault();
      document.execCommand(style);
      return;
    }
    if (e.key === 'Enter' && e.shiftKey && !e.nativeEvent.isComposing && document.queryCommandState('insertUnorderedList')) {
      e.preventDefault();
      document.execCommand('insertParagraph');
      return;
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.preventDefault();
    if (e.key === 'Escape') e.currentTarget.blur();
    onKeyDown?.(e);
  }
  return (
    <div
      ref={box}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-placeholder={placeholder}
      data-placeholder={placeholder}
      data-empty={empty || undefined}
      spellCheck
      className={`letter-box ${className}`}
      onFocus={() => {
        // Back where they were, or after what is already there. A click then puts it where they clicked.
        const was = caret.current;
        if (was && box.current!.contains(was.commonAncestorContainer)) pick(was);
        else toEnd();
      }}
      onInput={(e) => {
        const { inputType: kind, data } = e.nativeEvent as InputEvent;
        if (kind === 'insertText' && data === ' ') startsList(e.currentTarget);
        read(kind);
      }}
      onPaste={paste}
      onKeyDown={keys}
    />
  );
}
