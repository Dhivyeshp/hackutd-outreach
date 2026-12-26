/** What can go in a team chat or on an email, by the end of its name. The type we serve comes from here, never from whoever uploaded it. */
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', rtf: 'application/rtf', ics: 'text/calendar',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pages: 'application/vnd.apple.pages', numbers: 'application/vnd.apple.numbers', key: 'application/vnd.apple.keynote',
};
export const ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(',');
/** Vercel won't take a request much over 4 MB. */
export const MAX_FILE = 4_000_000;
export const MAX_FILES = 5;
/** All files on one email. Many inboxes refuse emails over 20 to 25 MB, and sending makes files a third bigger. */
export const MAX_MAIL = 15_000_000;

export interface ChatFileInfo {
  id: string;
  name: string;
  type: string;
  size: number;
}

export const typeOf = (name: string): string | null => TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? ''] ?? null;
/** Pictures every browser can show. */
export const showable = (type: string) => ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(type);
/** A plain file name: no folders, no invisible characters. The ending survives when it is cut short. */
export function cleanName(name: string): string {
  const plain = name.replace(/^.*[\\/]/, '').replace(/[\p{C}"]/gu, '').trim();
  const end = /\.[a-z0-9]+$/i.exec(plain)?.[0] ?? '';
  return plain.slice(0, plain.length - end.length).slice(0, 100) + end;
}
export const sizeText = (n: number) => (n < 1_000_000 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1_000_000).toFixed(1)} MB`);

export interface LinkPiece {
  text: string;
  href?: string;
}
/** Cut text into plain pieces and web links. Punctuation after a link stays outside it. */
export function splitLinks(text: string): LinkPiece[] {
  const out: LinkPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    let href = m[0].replace(/[.,;:!?'\]]+$/, '');
    if (href.endsWith(')') && !href.includes('(')) href = href.replace(/[).,;:!?]+$/, '');
    if (!URL.canParse(href)) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: linkName(href), href });
    at = m.index + href.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
const GOOGLE: Record<string, string> = { document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides', forms: 'Google Form' };
function linkName(href: string): string {
  const u = new URL(href);
  if (u.hostname === 'docs.google.com') return GOOGLE[u.pathname.split('/')[1]] ?? 'Google Docs';
  if (u.hostname === 'drive.google.com') return 'Google Drive';
  const short = `${u.host.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`;
  return short.length > 40 ? `${short.slice(0, 39)}…` : short;
}
