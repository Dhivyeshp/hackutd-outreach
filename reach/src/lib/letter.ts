import { escapeHtml } from './template';

const PARAGRAPH = '<p style="margin:0 0 1em">';
const LINK = /\[([^[\]\n]+)\]\((https?:\/\/[^\s)]+|[\w-]+(?:\.[\w-]+)+(?:\/[^\s)]*)?)\)/g;
const full = (url: string) => (/^https?:/.test(url) ? url : `https://${url}`);
const BULLET = /^\s?[-•*] +(?=\S)/;
const mark = (sign: string) => new RegExp(`(^|[\\s(>\u200b])\\${sign}(?=[^\\s${sign}])([^${sign}\\n]*[^\\s${sign}])\\${sign}(?=$|[\\s.,;:!?)<\u200b])`, 'g');
const BOLD = mark('*');
const ITALIC = mark('_');

/**
 * Two characters nobody sees, for what the marks alone can't say. EDGE beside a mark lets it start or end inside a word,
 * and AS_IS after a sign keeps it a plain sign. Neither is ever sent.
 */
export const EDGE = '\u200b';
export const AS_IS = '\u2060';
const unseen = (s: string) => s.replace(/[\u200b\u2060]/g, '');

/** Links first and set aside, so an underscore in an address never turns into italics. */
function line(text: string, clickable = true): string {
  const aside: string[] = [];
  const keep = (a: string) => `\u0000${aside.push(a) - 1}\u0000`;
  const back = (s: string): string => s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => back(aside[Number(i)]));
  return unseen(back(escapeHtml(text)
    .replace(/([*_[\]\-•])\u2060/g, (_, sign: string) => keep(sign))
    .replace(LINK, (_, words: string, url: string) => keep(`<a href="${full(url)}">${words}</a>`))
    .replace(/(https?:\/\/[^\s<\u0000\u200b]+?)([.,;:!?)]*)(?=\s|<|\u0000|\u200b|$)/g, (_, url: string, end: string) => keep(clickable ? `<a href="${url}">${url}</a>` : url) + end)
    .replace(BOLD, '$1<b>$2</b>')
    .replace(ITALIC, '$1<i>$2</i>')));
}

/** What someone typed, as the email shows it: *bold*, _italic_, [words](link) and lines that start with a dash. */
export function letterHtml(text: string): string {
  const out: string[] = [];
  for (const block of text.replaceAll('\u0000', '').replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    let words: string[] = [];
    let items: string[] = [];
    const flush = () => {
      if (words.length) out.push(`${PARAGRAPH}${words.join('<br>')}</p>`);
      if (items.length) out.push(`<ul style="margin:0 0 1em;padding-left:1.5em">${items.map((i) => `<li>${i}</li>`).join('')}</ul>`);
      words = [];
      items = [];
    };
    for (const l of block.split('\n')) {
      // An item nobody wrote anything in.
      if (l === '- ' || (l === '-' && items.length)) continue;
      const bullet = BULLET.test(l);
      if (bullet ? words.length : items.length) flush();
      if (bullet) items.push(line(l.replace(BULLET, '')));
      else if (l.trim() || words.length) words.push(line(l));
    }
    flush();
  }
  return out.join('');
}

/** The same for a mail program that shows no formatting. */
export const letterText = (text: string): string => unseen(text.replace(LINK, (_, words: string, url: string) => `${words} <${full(url)}>`));

/** One email, for mail programs with formatting and without. */
export interface Letter { text: string; html: string }
export const letter = (text: string): Letter => ({ text: letterText(text), html: letterHtml(text) });

const SIGNED = '<div class="gmail_signature">';
/** A signature with its own formatting, under what was written. */
export const signedHtml = (html: string, signature: string): string => `${html}${SIGNED}${signature}</div><br>`;

/** The same for the box it is written in: one block for every line, and only links with their own words are links. */
export function editorHtml(text: string): string {
  let out = '';
  let items = '';
  const flush = () => {
    if (items) out += `<ul>${items}</ul>`;
    items = '';
  };
  for (const l of text.replaceAll('\u0000', '').replace(/\r\n/g, '\n').split('\n')) {
    if (BULLET.test(l) || l === '- ') items += `<li>${line(l === '- ' ? '' : l.replace(BULLET, ''), false) || '<br>'}</li>`;
    else {
      flush();
      out += `<div>${line(l, false) || '<br>'}</div>`;
    }
  }
  flush();
  return out;
}
/** For a few lines of it somewhere else in SPARK. */
export const glanceHtml = (text: string): string =>
  text.replaceAll('\u0000', '').split('\n').map((l) => (BULLET.test(l) ? `• ${line(l.replace(BULLET, ''))}` : line(l))).join('\n').replaceAll('<a ', '<a target="_blank" rel="noreferrer" ');

/** Some words of a line that look the same. */
export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  href?: string;
}
export interface Line {
  bullet?: boolean;
  runs: Run[];
}

/** Signs that would turn into formatting stay signs. Inside bold every star has to. Addresses are left alone. */
const literal = (r: Run): string =>
  r.text.replace(/[\u0000\u200b\u2060\r\n]/g, '').split(/(https?:\/\/\S+)/).map((part, i) => {
    if (i % 2) return part;
    let s = part.replace(/\[(?=[^\]]+\]\()/g, `[${AS_IS}`).replace(/(^|[\s(>])([*_])(?=\S|$)/g, `$1$2${AS_IS}`);
    if (r.bold) s = s.replace(/\*(?!\u2060)/g, `*${AS_IS}`);
    if (r.italic) s = s.replace(/_(?!\u2060)/g, `_${AS_IS}`);
    return s;
  }).join('');
function piece(r: Run): string {
  if (!r.href || !r.text.trim()) return literal(r);
  const words = r.text.replace(/[\u0000\u200b\u2060\r\n]/g, '').replace(/\]/g, `]${AS_IS}`).replace(/\[/g, `[${AS_IS}`);
  // The words of a link are never read for marks, so only the brackets need care.
  return `[${words}](${r.href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')})`;
}
/** Puts the sign around the parts that have it, without the spaces at their ends. */
function around(parts: { text: string; marked: boolean }[], sign: string): string {
  let out = '';
  parts.forEach(({ text, marked }, i) => {
    const words = text.trim();
    if (!marked || !words) return void (out += text);
    const from = text.indexOf(words);
    const next = text.slice(from + words.length) || parts[i + 1]?.text || '';
    out += text.slice(0, from);
    if (out && !/\s$/.test(out)) out += EDGE;
    out += `${sign}${words}${/https?:\/\/\S+$/.test(words) ? EDGE : ''}${sign}`;
    if (next && !/^[\s.,;:!?)]/.test(next)) out += EDGE;
    out += text.slice(from + words.length);
  });
  return out;
}
/** Neighbours that share something become one. */
function grouped<T>(all: T[], same: (a: T, b: T) => boolean): T[][] {
  const out: T[][] = [];
  for (const one of all) {
    const last = out.at(-1);
    if (last && same(last[0], one)) last.push(one);
    else out.push([one]);
  }
  return out;
}
const italics = (runs: Run[]) => around(grouped(runs, (a, b) => !a.italic === !b.italic).map((g) => ({ text: g.map(piece).join(''), marked: !!g[0].italic })), '_');
/** What was written in the box, as the text SPARK keeps and `letterHtml` reads. */
export function markedText(lines: readonly Line[]): string {
  return lines.map(({ bullet, runs }) => {
    // A link is one thing, so it is bold when all of it is.
    const whole = grouped(runs.filter((r) => r.text), (a, b) => a.href === b.href && (!!a.href || (!a.bold === !b.bold && !a.italic === !b.italic)))
      .map((g): Run => ({ text: g.map((r) => r.text).join(''), href: g[0].href, bold: g.every((r) => r.bold), italic: g.every((r) => r.italic) }));
    const text = around(grouped(whole, (a, b) => a.bold === b.bold).map((g) => ({ text: italics(g), marked: !!g[0].bold })), '*');
    return bullet ? `- ${text.trimStart()}` : text.replace(/^(\s?[-•*])(?= +\S| $)/, `$1${AS_IS}`);
  }).join('\n');
}

const QUOTE = '<br><div class="gmail_quote">';
/** Between what you wrote and the email under it. */
export const beforeQuote = (html: string): string => html.split(QUOTE)[0];
export const quoteUnder = (html: string, quote: string): string => `${html}${QUOTE}${quote}</div>`;
/** True for our own HTML without any formatting, so its plain text says exactly the same. */
export const isPlainLetter = (html: string): boolean => html.trimStart().startsWith(PARAGRAPH) && !html.includes(SIGNED) && !/<(b|i|ul)[\s>]|<a href="([^"]*)">(?!\2<)/.test(html);
