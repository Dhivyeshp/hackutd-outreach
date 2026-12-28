import type { Line, Run } from './letter';

/** Reading formatted text off a page: the box someone writes in, or what they paste into it. */

const BLOCKS = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|TR|TABLE|PRE|SECTION|ARTICLE|HEADER|FOOTER|HR|DL|DT|DD)$/;
const SKIPPED = /^(STYLE|SCRIPT|HEAD|TITLE|TEMPLATE|TEXTAREA|SELECT|BUTTON)$/;

interface Look {
  bold: boolean;
  italic: boolean;
  href?: string;
  /** Spaces and line breaks count as they are. */
  exact: boolean;
}
function lookOf(el: HTMLElement, from: Look): Look {
  const { fontWeight: weight, fontStyle: slant, whiteSpace: space } = el.style;
  const bold = weight ? weight === 'bold' || weight === 'bolder' || Number(weight) >= 600 : from.bold || /^(B|STRONG|H[1-6])$/.test(el.tagName);
  const italic = slant ? slant !== 'normal' : from.italic || /^(I|EM)$/.test(el.tagName);
  const address = el.tagName === 'A' ? (el.getAttribute('href') ?? '') : '';
  return { bold, italic, href: /^https?:\/\//i.test(address) ? address : from.href, exact: space ? /^(pre|break)/.test(space) : from.exact || el.tagName === 'PRE' };
}

/** `exact` for the box itself. Pasted pages have line breaks in them that nobody sees. */
export function linesOf(root: HTMLElement, exact: boolean): Line[] {
  const lines: Line[] = [];
  let now: Line | null = null;
  let item = false;
  const line = () => {
    now ??= { bullet: item, runs: [] };
    item = false;
    return now;
  };
  const end = () => {
    if (now) lines.push(now);
    now = null;
  };
  const add = (run: Run) => void line().runs.push(run);
  const walk = (node: Node, look: Look) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.nodeValue ?? '').replaceAll('\u00a0', look.exact ? ' ' : '\u00a0');
      if (look.exact) {
        text.split('\n').forEach((part, i) => {
          if (i) {
            line();
            end();
          }
          if (part) add({ ...look, text: part });
        });
        return;
      }
      const flat = text.replace(/[ \t\r\n]+/g, ' ').replaceAll('\u00a0', ' ');
      const at = now?.runs.at(-1);
      const words = !at || /\s$/.test(at.text) ? flat.replace(/^ /, '') : flat;
      if (words) add({ ...look, text: words });
      return;
    }
    if (!(node instanceof HTMLElement) && !(node.nodeType === Node.ELEMENT_NODE && 'style' in node)) return;
    const el = node as HTMLElement;
    if (SKIPPED.test(el.tagName)) return;
    if (el.tagName === 'BR') {
      line();
      return end();
    }
    const block = BLOCKS.test(el.tagName);
    if (block) end();
    if (el.tagName === 'LI') item = true;
    for (const child of [...el.childNodes]) walk(child, lookOf(el, look));
    if (el.tagName === 'LI' && item) line();
    if (block) end();
    // The gap under a paragraph on other pages.
    if (!exact && el.tagName === 'P' && !/^0/.test(el.style.marginBottom) && !el.closest('li')) lines.push({ runs: [] });
  };
  for (const child of [...root.childNodes]) walk(child, { bold: false, italic: false, exact });
  end();
  if (!exact) while (lines.length && !lines.at(-1)!.bullet && !lines.at(-1)!.runs.length) lines.pop();
  return lines;
}

/** Pasted as plain text: signs stay signs, and lines that start with a dash become a list. */
export const plainLines = (text: string): Line[] =>
  text.replace(/\r\n?/g, '\n').split('\n').map((l) => {
    const item = /^\s*[-•] +(?=\S)/.exec(l);
    return { bullet: !!item, runs: [{ text: item ? l.slice(item[0].length) : l }] };
  });
