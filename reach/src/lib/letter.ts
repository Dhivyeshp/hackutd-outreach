import { escapeHtml } from './template';

const PARAGRAPH = '<p style="margin:0 0 1em">';
const LINK = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|[\w-]+(?:\.[\w-]+)+(?:\/[^\s)]*)?)\)/g;
const full = (url: string) => (/^https?:/.test(url) ? url : `https://${url}`);
const BULLET = /^\s?[-•*] +(?=\S)/;
const mark = (sign: string) => new RegExp(`(^|[\\s(>])\\${sign}(?=[^\\s${sign}])([^${sign}\\n]*[^\\s${sign}])\\${sign}(?=$|[\\s.,;:!?)<])`, 'g');
const BOLD = mark('*');
const ITALIC = mark('_');

/** Links first and set aside, so an underscore in an address never turns into italics. */
function line(text: string): string {
  const links: string[] = [];
  const keep = (a: string) => `\u0000${links.push(a) - 1}\u0000`;
  return escapeHtml(text)
    .replace(LINK, (_, words: string, url: string) => keep(`<a href="${full(url)}">${words}</a>`))
    .replace(/(https?:\/\/[^\s<\u0000]+?)([.,;:!?)]*)(?=\s|<|\u0000|$)/g, (_, url: string, end: string) => keep(`<a href="${url}">${url}</a>`) + end)
    .replace(BOLD, '$1<b>$2</b>')
    .replace(ITALIC, '$1<i>$2</i>')
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => links[Number(i)]);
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
export const letterText = (text: string): string => text.replace(LINK, (_, words: string, url: string) => `${words} <${full(url)}>`);

const QUOTE = '<br><div class="gmail_quote">';
/** Between what you wrote and the email under it. */
export const beforeQuote = (html: string): string => html.split(QUOTE)[0];
export const quoteUnder = (html: string, quote: string): string => `${html}${QUOTE}${quote}</div>`;
/** True for our own HTML without any formatting, so its plain text says exactly the same. */
export const isPlainLetter = (html: string): boolean => html.trimStart().startsWith(PARAGRAPH) && !/<(b|i|ul)[\s>]|<a href="([^"]*)">(?!\2<)/.test(html);
