import type { User } from '@prisma/client';
import { MAX_MAIL, sizeText } from './file-types';
import type { GmailClient } from './gmail';
import { headerValue, isPicture, partsOf, readableText, type MessagePart } from './gmail-parse';
import { HttpError } from './http-error';
import type { MimeFile } from './mime';
import { letter, quoteUnder, type Letter } from './letter';
import { escapeHtml } from './template';

interface Message { id?: string | null; internalDate?: string | null; payload?: MessagePart | null }

/** Longer than this goes along as plain text, so a reply never grows without end. */
const MAX_QUOTE = 200_000;
const when = (m: Message, timeZone: string) => {
  const d = new Date(Number(m.internalDate ?? 0));
  const day = d.toLocaleDateString('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return `${day} at ${d.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ')}`;
};

/** The formatting of an email without what belongs to its own page, so it can sit inside another one. */
export function innerHtml(payload: MessagePart | null | undefined): string {
  const raw = partsOf(payload).filter((p) => p.mimeType === 'text/html' && p.body?.data && !p.filename).map((p) => Buffer.from(p.body!.data!, 'base64url').toString('utf8')).join('\n');
  return raw
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<(script|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(html|head|body|meta|base|link|script)\b[^>]*>/gi, '')
    .trim();
}
const plainHtml = (text: string) => `<div>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</div>`;

/** Your words with the email they answer under them, the way every mail program does it. People added later can then follow. */
export function withQuote(words: string | Letter, m: Message, timeZone: string): Letter {
  const own = typeof words === 'string' ? letter(words) : words;
  const said = readableText(m.payload).replace(/\r\n/g, '\n').trimEnd();
  const line = `On ${when(m, timeZone)} ${headerValue(m.payload, 'From').replace(/\s+/g, ' ').trim()} wrote:`;
  const inner = innerHtml(m.payload);
  // Pictures inside the text aren't sent along, so they'd only show as broken.
  const html = inner && inner.length <= MAX_QUOTE ? inner.replace(/<img\b[^>]*\bcid:[^>]*>/gi, '') : plainHtml(said.slice(0, MAX_QUOTE));
  return {
    text: `${own.text}\n\n${line}\n\n${said.slice(0, MAX_QUOTE).split('\n').map((l) => (l.startsWith('>') ? `>${l}` : `> ${l}`)).join('\n')}`,
    html: quoteUnder(own.html, `<div dir="ltr" class="gmail_attr">${escapeHtml(line)}<br></div><blockquote class="gmail_quote" style="margin:0 0 0 0.8ex;border-left:1px solid #ccc;padding-left:1ex">${html}</blockquote>`),
  };
}

const HEADERS = ['From', 'Date', 'Subject', 'To', 'Cc'] as const;
/** Someone else's email under your words, with everything that was attached to it. */
export async function withForward(words: string | Letter, gmail: Pick<GmailClient, 'getMessage' | 'getAttachment'>, messageId: string, user: Pick<User, 'timezone'>): Promise<Letter & { files: MimeFile[] }> {
  const own = typeof words === 'string' ? letter(words) : words;
  const m = await gmail.getMessage(messageId);
  const head = HEADERS.map((h) => [h, h === 'Date' ? when(m, user.timezone) : headerValue(m.payload, h).replace(/\s+/g, ' ').trim()] as const).filter(([, v]) => v);
  const said = readableText(m.payload).trimEnd();
  const inner = innerHtml(m.payload);
  const parts = partsOf(m.payload).filter((p) => p.filename || isPicture(p));
  const total = parts.reduce((n, p) => n + (p.body?.size ?? 0), 0);
  if (total > MAX_MAIL) throw new HttpError(413, `The files on that email are over ${sizeText(MAX_MAIL)} together. Forward it in Gmail`);
  const files: MimeFile[] = [];
  for (const p of parts) {
    const data = p.body?.data ?? (p.body?.attachmentId ? await gmail.getAttachment(messageId, p.body.attachmentId) : '');
    // Better not sent than sent without a file nobody notices is missing.
    if (!data && p.body?.size) throw new HttpError(502, `Couldn't get ${p.filename || 'a picture'} from that email. Forward it in Gmail`);
    const id = headerValue(p, 'Content-ID').replace(/^<|>$/g, '');
    const placed = !!id && /^[\w.+@$-]+$/.test(id) && inner.toLowerCase().includes(`cid:${id.toLowerCase()}`);
    files.push({ name: p.filename || 'picture', type: p.mimeType && /^[\w.+-]+\/[\w.+-]+$/.test(p.mimeType) && !/^(multipart|message)\//i.test(p.mimeType) ? p.mimeType : 'application/octet-stream', data: Buffer.from(data, 'base64url'), ...(placed ? { cid: id } : {}) });
  }
  const mark = '---------- Forwarded message ---------';
  return {
    text: [own.text, `${mark}\n${head.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${said}`].filter(Boolean).join('\n\n'),
    html: `${own.html}<div class="gmail_quote"><div dir="ltr" class="gmail_attr">${mark}<br>${head.map(([k, v]) => `${k}: ${escapeHtml(v)}`).join('<br>')}<br></div><br>${inner || plainHtml(said)}</div>`,
    files,
  };
}
