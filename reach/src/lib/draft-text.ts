import { AS_IS, EDGE, letterHtml } from './letter';

/** Turning the formatting of a draft back into the text someone types in SPARK, but only when nothing gets lost. */

/** Signs nobody types, so a real star is never taken for bold. */
const BOLD = '\u0001';
const ITALIC = '\u0002';
const LINK = '\u0003';
const TO = '\u0004';
const END = '\u0005';
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

/** Null for one it doesn't know. */
function decode(s: string): string | null {
  let known = true;
  const text = s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]\w*));/gi, (_, dec?: string, hex?: string, name?: string) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
    if (code !== null) return code <= 0x10ffff ? String.fromCodePoint(code) : '';
    known &&= !!NAMED[name!];
    return NAMED[name!] ?? '';
  });
  return known ? text.replace(/[\u0000-\u0005]/g, '') : null;
}

const spacing = (style: string) => style.split(';').every((rule) => !rule.trim() || /^\s*(margin|padding)(-\w+)?\s*:/i.test(rule));
/** Attributes that change nothing about how it looks. */
const harmless = (name: string, value: string) => ['dir', 'class'].includes(name) || (name === 'style' && spacing(value));

/** The text with its formatting as signs, or null when there is anything in it that SPARK has no way to write. */
function signs(html: string): string | null {
  let out = '';
  let lists = 0;
  let link: { at: number; href: string } | null = null;
  const line = () => {
    if (out && !out.endsWith('\n')) out += '\n';
  };
  for (const [whole, tag, rest] of html.matchAll(/<!--[\s\S]*?-->|<\/?([a-z][a-z\d]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi)) {
    if (whole.startsWith('<!--')) continue;
    if (!tag) {
      if (whole === '<') return null;
      const text = decode(whole.replace(/[ \t\r\n]+/g, ' '));
      if (text === null) return null;
      out += (!out || /\s$/.test(out) ? text.replace(/^ /, '') : text).replaceAll('\u00a0', ' ');
      continue;
    }
    const closes = whole.startsWith('</');
    const has = [...rest.matchAll(/([\w-]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map((a) => [a[1].toLowerCase(), (a[2] ?? '').replace(/^["']|["']$/g, '')] as const);
    const name = tag.toLowerCase();
    if (name === 'a') {
      if (!closes) {
        const href = decode(has.find(([k]) => k === 'href')?.[1] ?? '');
        if (!href || link || has.some(([k, v]) => k === 'style' && !spacing(v))) return null;
        link = { at: out.length, href };
      } else if (link) {
        const words = out.slice(link.at);
        const same = (s: string) => s.replace(/^(https?:\/\/|mailto:)/i, '').replace(/\/$/, '').toLowerCase();
        // An address that Gmail made clickable by itself says all there is to say.
        if (same(words) !== same(link.href)) {
          if (!words.trim() || !/^https?:/i.test(link.href)) return null;
          out = `${out.slice(0, link.at)}${LINK}${words}${TO}${link.href}${END}`;
        }
        link = null;
      }
      continue;
    }
    if (has.some(([k, v]) => !harmless(k, v) && !(name === 'br' && k === 'clear'))) return null;
    if (name === 'br') out += '\n';
    else if (name === 'b' || name === 'strong') out += BOLD;
    else if (name === 'i' || name === 'em') out += ITALIC;
    else if (name === 'div') line();
    else if (name === 'p') {
      line();
      if (closes) out += '\n';
    } else if (name === 'ul') {
      line();
      lists += closes ? -1 : 1;
      if (lists > 1) return null;
    } else if (name === 'li') {
      line();
      if (!closes) out += '- ';
    } else if (name !== 'span') return null;
  }
  return out.replace(/ +\n/g, '\n').trimEnd();
}
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

/** The same as `marks` text, for a draft without formatting: null when SPARK would take its stars for bold. */
export const plainDraft = (text: string): string | null => {
  const back = signs(letterHtml(text));
  return back !== null && flat(back) === flat(text) ? text : null;
};

/** What to type in SPARK to get this very email, or null when that can't be done. */
export function typedText(html: string): string | null {
  const had = signs(html);
  if (had === null) return null;
  const links = (t: string) => t.replace(/\u0003([^\u0003-\u0005]*)\u0004([^\u0003-\u0005]*)\u0005/g, '[$1]($2)');
  const tidy = links(had.replaceAll(BOLD, '*').replaceAll(ITALIC, '_'));
  // Bold inside a word, or signs that are only signs, need more than the marks.
  const exact = links(had.replace(/[*_](?!\S*:\/\/)/g, `$&${AS_IS}`).replaceAll(BOLD, `${EDGE}*${EDGE}`).replaceAll(ITALIC, `${EDGE}_${EDGE}`));
  for (const text of [tidy, exact]) {
    const back = signs(letterHtml(text));
    if (back !== null && flat(back) === flat(had)) return text;
  }
  return null;
}

const letters = (html: string) => (decode(html.replace(/<(style|head)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '')) ?? '').replace(/\s+/g, '');
/**
 * A reply without the email Gmail put under it. SPARK adds that by itself when it is sent, so it can go, unless someone
 * wrote in it, or it isn't the email a reply from here would answer.
 */
export function aboveQuote(html: string, answered: readonly string[]): string | null {
  const at = html.search(/(<br\s*\/?>\s*)*<div\b[^>]*\bclass="gmail_quote\b/i);
  if (at < 0) return html;
  const inside = /<blockquote\b[^>]*>([\s\S]*)<\/blockquote>(\s|<\/div>|<br\s*\/?>)*$/i.exec(html.slice(at));
  const said = inside && letters(inside[1]);
  return said && answered.some((a) => letters(a) === said) ? html.slice(0, at) : null;
}
