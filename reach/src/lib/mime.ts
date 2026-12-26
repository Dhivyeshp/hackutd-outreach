import { randomBytes } from 'node:crypto';

export interface MimeInput {
  fromName: string;
  fromEmail: string;
  to: string;
  cc?: readonly string[];
  /** Gmail delivers to these and takes the header off, so nobody else sees them. */
  bcc?: readonly string[];
  subject: string;
  text: string;
  html: string;
  /** Message-ID of the email this answers. Makes it land in the same conversation, for them as well as for us. */
  inReplyTo?: string;
  references?: string;
}

const CRLF = '\r\n';
const hasNewline = (s: string) => /[\r\n]/.test(s);
const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);
const encodedWord = (s: string) => `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;

function wrap64(s: string): string {
  return Buffer.from(s, 'utf8').toString('base64').replace(/(.{76})/g, `$1${CRLF}`);
}

/** Build a multipart/alternative RFC 2822 message to one person. Only replies are copied to others. */
export function buildMime(m: MimeInput): string {
  const copies = [...(m.cc ?? []), ...(m.bcc ?? [])];
  for (const v of [m.fromName, m.fromEmail, m.to, m.subject, m.inReplyTo ?? '', m.references ?? '', ...copies]) {
    if (hasNewline(v)) throw new Error('Header injection rejected');
  }
  if (/[,;\s]/.test(m.to.trim())) throw new Error('Exactly one recipient is allowed');
  if (copies.some((a) => !/^[^,;\s<>@]+@[^,;\s<>@]+$/.test(a))) throw new Error('Not an address to copy in');
  const copied = (name: string, all: readonly string[] = []) => (all.length ? [`${name}: ${all.join(`,${CRLF} `)}`] : []);

  const display = isAscii(m.fromName) ? `"${m.fromName.replace(/(["\\])/g, '\\$1')}"` : encodedWord(m.fromName);
  const boundary = `spark_${randomBytes(12).toString('hex')}`;
  const part = (type: string, body: string) =>
    [`--${boundary}`, `Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap64(body)].join(CRLF);

  return [
    `From: ${display} <${m.fromEmail}>`,
    `To: ${m.to.trim()}`,
    ...copied('Cc', m.cc),
    ...copied('Bcc', m.bcc),
    `Subject: ${isAscii(m.subject) ? m.subject : encodedWord(m.subject)}`,
    m.inReplyTo ? `In-Reply-To: ${m.inReplyTo}${CRLF}References: ${m.references || m.inReplyTo}` : `List-Unsubscribe: <mailto:${m.fromEmail}?subject=unsubscribe>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    part('text/plain', m.text),
    part('text/html', m.html),
    `--${boundary}--`,
    '',
  ].join(CRLF);
}

export const toBase64Url = (raw: string): string => Buffer.from(raw, 'utf8').toString('base64url');
