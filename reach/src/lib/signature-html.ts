/** Gmail allows 10,000 characters. */
export const MAX_SIGNATURE_HTML = 20_000;

const ALONE = new Set(['br', 'img', 'hr']);
const TAGS = new Set([...ALONE, 'div', 'span', 'p', 'a', 'b', 'strong', 'i', 'em', 'u', 's', 'small', 'font', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const PLAIN = new Set(['alt', 'title', 'width', 'height', 'align', 'valign', 'border', 'cellpadding', 'cellspacing', 'bgcolor', 'color', 'face', 'size', 'dir', 'colspan', 'rowspan']);

function attribute(tag: string, name: string, value: string): string | null {
  const v = value.trim();
  if (name === 'style') return /url\s*\(|expression|@import|\\|&#/i.test(v) ? null : v;
  if (name === 'href') return tag === 'a' && /^(https?:\/\/|mailto:|tel:)/i.test(v) ? v : null;
  if (name === 'src') return tag === 'img' && /^https?:\/\//i.test(v) ? v.replace(/^http:/i, 'https:') : null;
  return PLAIN.has(name) ? v : null;
}

/** A signature made in Gmail, rebuilt from the formatting we know. Every tag is closed, so nothing leaks into the email around it. */
export function safeSignature(html: string): string {
  const open: string[] = [];
  let out = '';
  const body = html.slice(0, MAX_SIGNATURE_HTML).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|title|head|svg|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, '');
  for (const [all, end, name, rest] of body.matchAll(/<(\/?)([a-z][a-z0-9]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|<|[^<]+/gi)) {
    if (!name) {
      out += all === '<' ? '&lt;' : all;
      continue;
    }
    const tag = name.toLowerCase();
    if (!TAGS.has(tag)) continue;
    if (end) {
      if (!open.includes(tag)) continue;
      for (let last = ''; last !== tag; ) out += `</${(last = open.pop()!)}>`;
      continue;
    }
    const kept: string[] = [];
    for (const [, key, a, b, c] of rest.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      const value = attribute(tag, key.toLowerCase(), a ?? b ?? c ?? '');
      if (value !== null) kept.push(` ${key.toLowerCase()}="${value.replace(/"/g, '&quot;').replace(/</g, '&lt;')}"`);
    }
    if (tag === 'img' && !kept.some((k) => k.startsWith(' src='))) continue;
    out += `<${tag}${kept.join('')}>`;
    if (!ALONE.has(tag)) open.push(tag);
  }
  while (open.length) out += `</${open.pop()}>`;
  return /<img\b/.test(out) || out.replace(/<[^>]*>|&nbsp;|\s/g, '') ? out.trim() : '';
}
