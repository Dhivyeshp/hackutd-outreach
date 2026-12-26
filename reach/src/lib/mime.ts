import { randomBytes } from 'node:crypto';

export interface MimeFile {
  name: string;
  type: string;
  data: Uint8Array;
}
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
  files?: readonly MimeFile[];
}

const CRLF = '\r\n';
const hasNewline = (s: string) => /[\r\n]/.test(s);
const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);
const encodedWord = (s: string) => `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;

const wrap64 = (b: Buffer): string => b.toString('base64').replace(/(.{76})(?=.)/g, `$1${CRLF}`);

/** One file. The name is given twice: plainly for old mail programs, and with its accents for the rest. */
function filePart(f: MimeFile): string {
  if (!/^[\w.+-]+\/[\w.+-]+$/.test(f.type)) throw new Error('Not a file type');
  const plain = f.name.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7e]|["\\]/g, '_');
  const full = encodeURIComponent(f.name.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return [
    `Content-Type: ${f.type}; name="${plain}"`,
    `Content-Disposition: attachment; filename="${plain}";${CRLF} filename*=UTF-8''${full}`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap64(Buffer.from(f.data)),
  ].join(CRLF);
}

/** Parts one after another, with the header that says where each one ends. */
function multipart(kind: 'alternative' | 'mixed', parts: readonly string[]): string {
  const boundary = `spark_${randomBytes(12).toString('hex')}`;
  return [`Content-Type: multipart/${kind}; boundary="${boundary}"`, '', ...parts.map((p) => `--${boundary}${CRLF}${p}`), `--${boundary}--`, ''].join(CRLF);
}

/** Build an RFC 2822 message to one person, as text and HTML, with any files after it. Only replies are copied to others. */
export function buildMime(m: MimeInput): string {
  const copies = [...(m.cc ?? []), ...(m.bcc ?? [])];
  for (const v of [m.fromName, m.fromEmail, m.to, m.subject, m.inReplyTo ?? '', m.references ?? '', ...copies]) {
    if (hasNewline(v)) throw new Error('Header injection rejected');
  }
  if (/[,;\s]/.test(m.to.trim())) throw new Error('Exactly one recipient is allowed');
  if (copies.some((a) => !/^[^,;\s<>@]+@[^,;\s<>@]+$/.test(a))) throw new Error('Not an address to copy in');
  const copied = (name: string, all: readonly string[] = []) => (all.length ? [`${name}: ${all.join(`,${CRLF} `)}`] : []);

  const display = isAscii(m.fromName) ? `"${m.fromName.replace(/(["\\])/g, '\\$1')}"` : encodedWord(m.fromName);
  const part = (type: string, body: string) => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap64(Buffer.from(body, 'utf8'))].join(CRLF);
  const letter = multipart('alternative', [part('text/plain', m.text), part('text/html', m.html)]);

  return [
    `From: ${display} <${m.fromEmail}>`,
    `To: ${m.to.trim()}`,
    ...copied('Cc', m.cc),
    ...copied('Bcc', m.bcc),
    `Subject: ${isAscii(m.subject) ? m.subject : encodedWord(m.subject)}`,
    m.inReplyTo ? `In-Reply-To: ${m.inReplyTo}${CRLF}References: ${m.references || m.inReplyTo}` : `List-Unsubscribe: <mailto:${m.fromEmail}?subject=unsubscribe>`,
    'MIME-Version: 1.0',
    m.files?.length ? multipart('mixed', [letter, ...m.files.map(filePart)]) : letter,
  ].join(CRLF);
}

export const toBase64Url = (raw: string): string => Buffer.from(raw, 'utf8').toString('base64url');
