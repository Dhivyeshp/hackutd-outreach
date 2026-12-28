import { randomBytes } from 'node:crypto';

export interface MimeFile {
  name: string;
  type: string;
  data: Uint8Array;
  /** The id the HTML shows this picture by, when it sits inside the text. */
  cid?: string;
}
export interface MimeInput {
  fromName: string;
  fromEmail: string;
  /** Text is one person. Several come as a list. */
  to: string | readonly string[];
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
  /** Written by hand to these people, so without the header that marks a mailing. */
  personal?: boolean;
}

/** The header on drafts that SPARK wrote. */
export const DRAFT_MARK = 'X-Spark-Draft';

const ADDRESS = /^[^,;\s<>@]+@[^,;\s<>@]+$/;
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
    ...(f.cid ? [`Content-ID: <${f.cid}>`] : []),
    `Content-Disposition: ${f.cid ? 'inline' : 'attachment'}; filename="${plain}";${CRLF} filename*=UTF-8''${full}`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap64(Buffer.from(f.data)),
  ].join(CRLF);
}

/** Parts one after another, with the header that says where each one ends. */
function multipart(kind: 'alternative' | 'related' | 'mixed', parts: readonly string[]): string {
  const boundary = `spark_${randomBytes(12).toString('hex')}`;
  return [`Content-Type: multipart/${kind}; boundary="${boundary}"`, '', ...parts.map((p) => `--${boundary}${CRLF}${p}`), `--${boundary}--`, ''].join(CRLF);
}

const copied = (name: string, all: readonly string[] = []) => (all.length ? [`${name}: ${all.join(`,${CRLF} `)}`] : []);
const fromLine = (name: string, email: string) => `From: ${isAscii(name) ? `"${name.replace(/(["\\])/g, '\\$1')}"` : encodedWord(name)} <${email}>`;
const subjectLine = (s: string) => `Subject: ${isAscii(s) ? s : encodedWord(s)}`;
const part = (type: string, body: string) => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', wrap64(Buffer.from(body, 'utf8'))].join(CRLF);
const words = (m: { text: string; html: string }) => multipart('alternative', [part('text/plain', m.text), part('text/html', m.html)]);

/** What an unfinished email is kept in: as buildMime, but it may be to nobody yet. `mark` is SPARK's own note about it. */
export function draftMime(m: Pick<MimeInput, 'fromName' | 'fromEmail' | 'cc' | 'bcc' | 'subject' | 'text' | 'html' | 'inReplyTo' | 'references'> & { to: readonly string[]; mark: string }): string {
  if ([m.fromName, m.fromEmail, m.subject, m.inReplyTo ?? '', m.references ?? '', m.mark].some(hasNewline)) throw new Error('Header injection rejected');
  if ([...m.to, ...(m.cc ?? []), ...(m.bcc ?? [])].some((a) => !ADDRESS.test(a))) throw new Error('Not an address to write to');
  return [
    fromLine(m.fromName, m.fromEmail),
    ...copied('To', m.to),
    ...copied('Cc', m.cc),
    ...copied('Bcc', m.bcc),
    subjectLine(m.subject),
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${m.references || m.inReplyTo}`] : []),
    `${DRAFT_MARK}: ${m.mark.replace(/(.{70})(?=.)/g, `$1${CRLF} `)}`,
    'MIME-Version: 1.0',
    words(m),
  ].join(CRLF);
}

/** Build an RFC 2822 message to one person, as text and HTML, with any files after it. Only replies are copied to others. */
export function buildMime(m: MimeInput): string {
  const copies = [...(m.cc ?? []), ...(m.bcc ?? [])];
  const to = typeof m.to === 'string' ? [m.to.trim()] : m.to;
  for (const v of [m.fromName, m.fromEmail, ...to, m.subject, m.inReplyTo ?? '', m.references ?? '', ...copies]) {
    if (hasNewline(v)) throw new Error('Header injection rejected');
  }
  if (!to.length || (typeof m.to === 'string' && /[,;\s]/.test(m.to.trim()))) throw new Error('Exactly one recipient is allowed');
  if (typeof m.to !== 'string' && to.some((a) => !ADDRESS.test(a))) throw new Error('Not an address to write to');
  if (copies.some((a) => !ADDRESS.test(a))) throw new Error('Not an address to copy in');
  const inside = (m.files ?? []).filter((f) => f.cid);
  const beside = (m.files ?? []).filter((f) => !f.cid);
  const letter = inside.length ? multipart('related', [words(m), ...inside.map(filePart)]) : words(m);

  return [
    fromLine(m.fromName, m.fromEmail),
    ...copied('To', to),
    ...copied('Cc', m.cc),
    ...copied('Bcc', m.bcc),
    subjectLine(m.subject),
    ...(m.inReplyTo
      ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${m.references || m.inReplyTo}`]
      : m.personal ? [] : [`List-Unsubscribe: <mailto:${m.fromEmail}?subject=unsubscribe>`]),
    'MIME-Version: 1.0',
    beside.length ? multipart('mixed', [letter, ...beside.map(filePart)]) : letter,
  ].join(CRLF);
}

export const toBase64Url = (raw: string): string => Buffer.from(raw, 'utf8').toString('base64url');
