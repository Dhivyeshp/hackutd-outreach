import { prisma } from './db';
import type { GmailClient } from './gmail';
import { htmlToText } from './html';
import { letter, letterHtml, letterText, signedHtml, type Letter } from './letter';
import { upsertSetting } from './settings';
import { safeSignature } from './signature-html';
import { appendFooter } from './template';

export const MAX_SIGNATURE = 1_000;
export interface Signature {
  text: string;
  /** The formatting and pictures, when it was copied from Gmail. */
  html: string;
}
const keysOf = (userId: string) => [`signature:${userId}`, `signatureHtml:${userId}`] as const;

export async function signatureOf(userId: string): Promise<Signature> {
  const [text, html] = keysOf(userId);
  const rows = await prisma.setting.findMany({ where: { key: { in: [text, html] } } });
  const valueOf = (key: string) => rows.find((r) => r.key === key)?.value ?? '';
  return { text: valueOf(text), html: valueOf(html) };
}
export async function setSignature(userId: string, s: Signature): Promise<Signature> {
  const [text, html] = keysOf(userId);
  await prisma.$transaction([upsertSetting(text, s.text), upsertSetting(html, s.html)]);
  return s;
}

/** The one Gmail puts under new emails from this address. Empty when there is none. */
export async function gmailSignature(gmail: Pick<GmailClient, 'signature'>, email: string): Promise<Signature> {
  const html = safeSignature(await gmail.signature(email));
  return { html, text: html && htmlToText(html) };
}
/** What someone wrote, with their signature under it when the email was written with one showing, and the opt-out line last. */
export async function signed(userId: string, text: string, sign: boolean, mailingAddress?: string): Promise<Letter> {
  const s = sign ? await signatureOf(userId) : { text: '', html: '' };
  const words = s.text ? `${text}\n\n--\n${s.text}`.trimStart() : text;
  const all = mailingAddress === undefined ? words : appendFooter(words, mailingAddress);
  if (!s.html) return letter(all);
  const footer = mailingAddress === undefined ? '' : letterHtml(appendFooter('', mailingAddress).trimStart());
  return { text: letterText(all), html: signedHtml(letterHtml(text), s.html) + footer };
}
