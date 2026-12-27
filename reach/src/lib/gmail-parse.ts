import { htmlToText } from './html';

export interface MessagePart {
  filename?: string | null;
  mimeType?: string | null;
  partId?: string | null;
  body?: { data?: string | null; attachmentId?: string | null; size?: number | null } | null;
  parts?: MessagePart[] | null;
  headers?: { name?: string | null; value?: string | null }[] | null;
}

export function headerValue(payload: MessagePart | undefined | null, name: string): string {
  const h = payload?.headers?.find((x) => x.name?.toLowerCase() === name.toLowerCase());
  return h?.value ?? '';
}

const decode = (data: string) => Buffer.from(data, 'base64url').toString('utf8');

/** Collect text/plain bodies from a (possibly nested) Gmail message payload. */
export function extractText(payload: MessagePart | undefined | null): string {
  if (!payload) return '';
  const out: string[] = [];
  const walk = (p: MessagePart) => {
    if (p.mimeType === 'text/plain' && p.body?.data) out.push(decode(p.body.data));
    p.parts?.forEach(walk);
  };
  walk(payload);
  if (!out.length && payload.body?.data) out.push(decode(payload.body.data));
  return out.join('\n');
}

/** The message as something to read: its plain text, or its HTML turned into text when that is all there is. */
export function readableText(payload: MessagePart | undefined | null): string {
  const html: string[] = [];
  let plain = false;
  const walk = (p: MessagePart) => {
    if (p.mimeType === 'text/plain' && p.body?.data) plain = true;
    if (p.mimeType === 'text/html' && p.body?.data) html.push(decode(p.body.data));
    p.parts?.forEach(walk);
  };
  if (payload) walk(payload);
  return !plain && html.length ? htmlToText(html.join('\n')) : extractText(payload);
}

const allParts = (p: MessagePart): MessagePart[] => [p, ...(p.parts ?? []).flatMap(allParts)];

export const partsOf = (payload: MessagePart | undefined | null): MessagePart[] => (payload ? allParts(payload) : []);

/** The picture formats every browser shows. SVG is left out because it can carry scripts. */
export const isPicture = (p: MessagePart): boolean => /^image\/(png|jpe?g|gif|webp)$/i.test(p.mimeType ?? '') && !!p.partId;

export const findPart = (payload: MessagePart | undefined | null, partId: string): MessagePart | undefined => (payload ? allParts(payload).find((p) => p.partId === partId) : undefined);

/** Files to offer under the email. Pictures are shown instead. */
export const attachedFiles = (payload: MessagePart | undefined | null): { part: string; name: string; size: number }[] =>
  partsOf(payload).filter((p) => p.filename && p.partId && !isPicture(p)).map((p) => ({ part: p.partId!, name: p.filename!, size: p.body?.size ?? 0 }));

/** Bigger than this is a newsletter or worse, and the plain text reads better. */
const MAX_HTML = 500_000;

/**
 * The email's own formatting, with pictures inside it ("cid:" links) pointed at `src`, plus the attached pictures that
 * the text doesn't place anywhere. The HTML is whatever the sender wrote: only ever show it through EmailBody.
 */
export function richBody(payload: MessagePart | undefined | null, src: (partId: string) => string): { html: string | null; pictures: { src: string; name: string }[] } {
  if (!payload) return { html: null, pictures: [] };
  const parts = allParts(payload);
  const pictures = parts.filter(isPicture);
  const byId = new Map(pictures.map((p) => [headerValue(p, 'Content-ID').replace(/^<|>$/g, '').toLowerCase(), p.partId!]).filter(([id]) => id) as [string, string][]);
  const placed = new Set<string>();
  const raw = parts.filter((p) => p.mimeType === 'text/html' && p.body?.data && !p.filename).map((p) => decode(p.body!.data!)).join('\n');
  const html = raw.length > MAX_HTML ? '' : raw.replace(/\bcid:([^"'\s)>]+)/gi, (whole, id: string) => {
    const part = byId.get(id.toLowerCase()) ?? byId.get(safeDecode(id).toLowerCase());
    if (!part) return whole;
    placed.add(part);
    return src(part);
  });
  return { html: html || null, pictures: pictures.filter((p) => !placed.has(p.partId!)).map((p) => ({ src: src(p.partId!), name: p.filename || 'Picture' })) };
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Bare address from "Name <a@b.com>" or "a@b.com". */
export function addressOf(headerFrom: string): string {
  const m = headerFrom.match(/<([^>]+)>/);
  return (m ? m[1] : headerFrom).trim().toLowerCase();
}

/** The people in a To or Cc header. A comma inside a quoted name doesn't count. */
export const people = (header: string): string[] => (header.match(/("[^"]*"|[^,"])+/g) ?? []).map((p) => p.trim()).filter(Boolean);
/** The name in a From header, or the address when there is none. */
export const nameOf = (from: string) => from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '').trim() || addressOf(from);
