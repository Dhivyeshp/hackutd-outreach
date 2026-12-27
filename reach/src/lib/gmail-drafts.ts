import { createHash } from 'node:crypto';
import type { User } from '@prisma/client';
import { z } from 'zod';
import { fileInfo } from './chat-files';
import { withGmail } from './conversation';
import { copiesSchema } from './copies';
import { prisma } from './db';
import { assertSameDraft, changedDraft, draftKey, freeSlot, goneDraft, keyOf, missing, saveId, setSlot, slotOf } from './draft-slot';
import { aboveQuote, plainDraft, typedText } from './draft-text';
import type { ChatFileInfo } from './file-types';
import { GmailError, type GmailClient } from './gmail';
import { addressOf, headerValue, partsOf, people, readableText } from './gmail-parse';
import { mayTidy, noteScope } from './gmail-scope';
import { HttpError } from './http-error';
import { answerTo } from './inbox';
import { letterHtml } from './letter';
import { LOOSE } from './mail-files';
import { DRAFT_MARK, draftMime, toBase64Url } from './mime';
import { innerHtml } from './quote';
import { acquireLease } from './settings';
import { escapeHtml } from './template';
import { newMailFields } from './write-mail';

/** Unfinished emails, kept as drafts in the writer's own Gmail. Which draft is which is in draft-slot.ts. */

type Message = Awaited<ReturnType<GmailClient['getThread']>>[number];
type Forward = z.infer<typeof newMailFields.forward>;

const recipients = copiesSchema.cc;
const picked = z.object({ id: z.string().max(40), name: z.string().max(300) });
/** An email as it is being written, so nothing in it is required. */
export const draftBody = z.object({
  key: draftKey,
  /** The last save this window knows of, and newer ones it never heard back about. */
  base: saveId.optional(),
  tried: z.array(saveId).max(10).default([]),
  /** What this save is called from now on. */
  save: saveId,
  /** Writes over whatever is there. Only after someone chose to. */
  force: z.boolean().default(false),
  to: recipients,
  ...copiesSchema,
  subject: z.string().max(300).default(''),
  text: z.string().max(10_000).default(''),
  files: z.array(picked).max(5).default([]),
  forward: newMailFields.forward,
});
export type DraftBody = z.infer<typeof draftBody>;

/** What only SPARK knows about a draft, in a header that Gmail drops when the draft is changed there. */
const mark = z.object({
  key: draftKey,
  save: saveId,
  /** How long the text is and what it added up to, so a changed draft is never taken for ours. */
  size: z.number(),
  sum: z.string(),
  files: z.array(picked).default([]),
  forward: newMailFields.forward,
});
type Mark = z.infer<typeof mark>;
const unix = (s: string) => s.replace(/\r\n/g, '\n');
const sumOf = (text: string, html: string) => createHash('sha256').update(`${text}\0${unix(html).trim()}`).digest('base64url');

/** Files and forwarded emails stay in SPARK until it is sent. Said in the draft, so nobody sends it from Gmail without them. */
function stays(d: Pick<DraftBody, 'files' | 'forward'>): string {
  const what = [...d.files.map((f) => f.name), ...(d.forward ? [`the email from ${d.forward.from || 'someone'} you are forwarding`] : [])];
  return what.length ? `<p style="color:#b80045">Not in this draft: ${escapeHtml(what.join(', '))}. Send it from SPARK to include ${what.length > 1 ? 'them' : 'it'}, or add ${what.length > 1 ? 'them' : 'it'} here and delete this line.</p>` : '';
}
export function markedDraft(d: DraftBody): { text: string; html: string; mark: string } {
  const html = letterHtml(d.text) + stays(d);
  const note: Mark = { key: d.key, save: d.save, size: d.text.length, sum: sumOf(d.text, html), files: d.files, forward: d.forward };
  return { text: d.text, html, mark: Buffer.from(JSON.stringify(note)).toString('base64url') };
}

const bodies = (m: Message, type: string) => partsOf(m.payload).filter((p) => p.mimeType === type && p.body?.data).map((p) => Buffer.from(p.body!.data!, 'base64url').toString('utf8'));
/** Our own note and the exact text that was typed, unless anyone has touched the draft since. */
export function readMark(m: Message): (Mark & { text: string }) | null {
  if (partsOf(m.payload).some((p) => p.filename)) return null;
  try {
    const note = mark.parse(JSON.parse(Buffer.from(headerValue(m.payload, DRAFT_MARK).replace(/\s/g, ''), 'base64url').toString('utf8')));
    const text = unix(bodies(m, 'text/plain').join('')).slice(0, note.size);
    return sumOf(text, bodies(m, 'text/html').join('')) === note.sum ? { ...note, text } : null;
  } catch {
    return null;
  }
}

const is = (label: string) => (m: Message) => !!m.labelIds?.includes(label);
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
const bare = (s: string) => oneLine(s).replace(/^(re:\s*)+/i, '').toLowerCase();

/** One draft, as the browser gets it. */
export interface Opened {
  id: string;
  version: string;
  thread: string;
  /** Where to go on with it in SPARK. Null when only Gmail can. */
  key: string | null;
  base: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  text: string;
  files: ChatFileInfo[];
  /** Files that were on it and aren't in SPARK any more. */
  lost: string[];
  forward?: Forward;
}

const list = (m: Message, name: string) => people(headerValue(m.payload, name)).map(addressOf);
const headOf = (m: Message) => ({ to: list(m, 'To'), cc: list(m, 'Cc'), bcc: list(m, 'Bcc'), subject: oneLine(headerValue(m.payload, 'Subject')) });

/** What someone would have to type in SPARK to get this draft, or null when something would be lost on the way. */
export function writable(m: Message, real: readonly Message[], me: string): Pick<Opened, 'to' | 'cc' | 'bcc' | 'subject' | 'text'> | null {
  const { subject, ...addresses } = headOf(m);
  const head = z.object({ to: recipients, ...copiesSchema }).safeParse(addresses);
  if (!head.success || subject.length > 300 || addressOf(headerValue(m.payload, 'From')) !== me.toLowerCase()) return null;
  // Anything but text in it is a file or a picture.
  if (partsOf(m.payload).some((p) => p.filename || p.body?.attachmentId || !/^(text\/(plain|html)|multipart\/.+)$/.test(p.mimeType ?? ''))) return null;
  let quoted: string[] = [];
  if (real.length) {
    // A reply from here goes to whoever wrote last, under the subject the conversation has.
    if (head.data.to.length > 1 || (head.data.to[0] && head.data.to[0] !== answerTo(real, me)?.to) || bare(subject) !== bare(headerValue(real[0].payload, 'Subject'))) return null;
    const last = real.at(-1)!;
    quoted = [innerHtml(last.payload), escapeHtml(readableText(last.payload))];
  }
  const html = bodies(m, 'text/html').join('\n');
  const own = html && aboveQuote(html, quoted);
  const text = own === null ? null : html ? typedText(own) : plainDraft(unix(bodies(m, 'text/plain').join('\n')).trimEnd());
  return text === null || text.length > 10_000 ? null : { ...head.data, subject, text };
}

const allowed = async (user: User) => {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  if (!(await mayTidy(user.id))) throw notAllowed();
};
const notAllowed = () => new HttpError(409, "SPARK can't keep drafts in your Gmail yet. Connect it once more to allow it", 'E_GMAIL_SCOPE');
/** Google can take the permission back without telling. Noted, so it isn't tried again until they connect. */
const gmailOf = <T>(user: User, work: (gmail: GmailClient) => Promise<T>): Promise<T> =>
  withGmail(user, async (gmail) => {
    try {
      return await work(gmail);
    } catch (e) {
      if (!(e instanceof GmailError) || !/insufficient.*(permission|scope)/i.test(e.message)) throw e;
      await noteScope(user.id, '');
      throw notAllowed();
    }
  });

const WAIT_MS = 1_000;
/** One change to a draft at a time: a closing window's last save can meet the first one after a reload. */
async function alone<T>(userId: string, key: string, work: () => Promise<T>): Promise<T> {
  const name = `draft:${userId}:${key}`;
  for (let n = 0; !(await acquireLease(name, 60_000)); n++) {
    if (n === 8) throw new HttpError(409, 'This draft is still being saved. Try again in a moment', 'E_DRAFT_BUSY');
    await new Promise((r) => setTimeout(r, WAIT_MS));
  }
  try {
    return await work();
  } finally {
    await prisma.setting.deleteMany({ where: { key: `lease:${name}` } });
  }
}

/** The draft of a save nobody heard back about, so it isn't made twice. Only the newest few can be it. */
async function findLost(gmail: GmailClient, key: string) {
  for (const d of (await gmail.listDrafts(undefined, 5)).drafts) {
    const m = d.id ? await gmail.getDraft(d.id).catch(() => null) : null;
    const note = m && readMark(m);
    if (note?.key === key) return { id: d.id!, version: m!.id ?? '', save: note.save };
  }
  return null;
}

/** Saves an unfinished email over its own draft, or as a new one. Never over what someone changed elsewhere. */
export async function keepDraft(user: User, d: DraftBody): Promise<{ saved: true }> {
  await allowed(user);
  return alone(user.id, d.key, () =>
    gmailOf(user, async (gmail) => {
      const known = [d.base, ...d.tried];
      let slot: { id: string; version: string; save: string } | null = await slotOf(user.id, d.key);
      if (!slot && d.base && !d.force) throw goneDraft();
      if (!slot && d.tried.length) slot = await findLost(gmail, d.key);
      let now: Message | null = null;
      if (slot) {
        now = await gmail.getDraft(slot.id).catch((e: unknown) => (missing(e) ? null : Promise.reject(e)));
        if (!now && !d.force) throw goneDraft();
        if (now && !d.force && (now.id !== slot.version || !known.includes(slot.save))) throw changedDraft();
      }

      const thread = d.key.startsWith('mail.') ? d.key.slice(5) : undefined;
      let reply: { to: string[]; subject: string; inReplyTo: string; references: string } | null = null;
      if (thread && now) {
        const { to, subject } = headOf(now);
        reply = { to, subject, inReplyTo: oneLine(headerValue(now.payload, 'In-Reply-To')), references: oneLine(headerValue(now.payload, 'References')) };
      } else if (thread) {
        const real = (await gmail.getThread(thread)).filter((m) => !is('DRAFT')(m) && !is('TRASH')(m));
        const to = answerTo(real, user.email);
        if (!to) throw new HttpError(409, "There's nobody to reply to here");
        const subject = oneLine(headerValue(real[0].payload, 'Subject')) || '(no subject)';
        const inReplyTo = oneLine(headerValue(real.at(-1)!.payload, 'Message-ID'));
        reply = { to: [to.to], subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`, inReplyTo, references: oneLine(`${headerValue(real.at(-1)!.payload, 'References')} ${inReplyTo}`) };
      }
      const raw = draftMime({ fromName: user.name || user.email, fromEmail: user.email, to: d.to, cc: d.cc, bcc: d.bcc, subject: oneLine(d.subject), ...reply, ...markedDraft(d) });
      const put = await gmail.putDraft(toBase64Url(raw), { id: now ? slot!.id : undefined, threadId: thread });
      await setSlot(user.id, d.key, { ...put, save: d.save, at: Date.now(), files: d.files.map((f) => f.id) });
      return { saved: true };
    }),
  );
}

/** Always the same for one draft, so opened on two computers it still can't go out twice. */
function idFor(userId: string, draftId: string): string {
  const h = createHash('sha256').update(`${userId}:${draftId}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Gmail's ids for the drafts these emails are. */
async function draftIds(gmail: GmailClient, wanted: readonly Message[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  let page: string | undefined;
  for (let n = 0; n < 5; n++) {
    const { drafts, next } = await gmail.listDrafts(page);
    for (const d of drafts) if (d.id && d.message?.id) ids.set(d.message.id, d.id);
    if (!next || wanted.every((m) => ids.has(m.id!))) break;
    page = next;
  }
  return ids;
}

async function open(user: User, gmail: GmailClient, thread: string): Promise<Opened[]> {
  const all = (await gmail.getThread(thread)).filter((m) => !is('TRASH')(m));
  const real = all.filter((m) => !is('DRAFT')(m));
  const drafts = all.filter(is('DRAFT')).reverse();
  if (!drafts.length) return [];
  const ids = await draftIds(gmail, drafts);
  const out: Opened[] = [];
  for (const m of drafts) {
    const id = ids.get(m.id!);
    if (!id) continue;
    const version = m.id!;
    const note = readMark(m);
    const parts = note ? { ...headOf(m), text: note.text } : writable(m, real, user.email);
    // One reply box in a conversation, so only the newest draft goes in it.
    const place = real.length ? `mail.${thread}` : note?.key.startsWith('mail.') ? null : (note?.key ?? (await keyOf(user.id, id)) ?? `new.${idFor(user.id, id)}`);
    const key = parts && !out.length ? place : null;
    const had = key ? await slotOf(user.id, key) : null;
    // Changed since SPARK saved it: a new name, so a window with the older one notices.
    const base = (had?.id === id ? had.version === version && had.save : note?.save) || `g${version}`;
    const kept = note?.files.length ? await prisma.chatFile.findMany({ where: { id: { in: note.files.map((f) => f.id) }, ownerId: user.id, ...LOOSE }, ...fileInfo }) : [];
    if (key) await setSlot(user.id, key, { id, version, save: base, at: Date.now(), files: kept.map((f) => f.id) });
    out.push({
      id, version, thread, key, base,
      ...(parts ?? { ...headOf(m), text: readableText(m.payload) }),
      files: kept,
      lost: note?.files.filter((f) => !kept.some((k) => k.id === f.id)).map((f) => f.name) ?? [],
      forward: note?.forward,
    });
  }
  return out;
}

/** The drafts in one conversation, newest first. */
export async function draftsIn(user: User, thread: string): Promise<Opened[]> {
  await allowed(user);
  return gmailOf(user, (gmail) => open(user, gmail, thread));
}
/** What Gmail has now for an email being written here. */
export async function draftFor(user: User, key: string): Promise<Opened[]> {
  await allowed(user);
  const slot = await slotOf(user.id, key);
  if (!slot) return [];
  return gmailOf(user, async (gmail) => {
    const m = await gmail.getDraft(slot.id).catch((e: unknown) => (missing(e) ? null : Promise.reject(e)));
    return m?.threadId ? (await open(user, gmail, m.threadId)).filter((d) => d.id === slot.id) : [];
  });
}

export const discardBody = z.union([z.object({ key: draftKey, base: saveId }), z.object({ id: saveId, version: saveId })]);
/** Deletes one draft for good, if it is still the one they were looking at. */
export async function discardDraft(user: User, d: z.infer<typeof discardBody>): Promise<void> {
  await allowed(user);
  await gmailOf(user, async (gmail) => {
    const gone = (e: unknown) => (missing(e) ? null : Promise.reject(e));
    const key = 'key' in d ? d.key : await keyOf(user.id, d.id);
    const slot = key ? await slotOf(user.id, key) : null;
    const id = 'key' in d ? slot?.id : d.id;
    if ('key' in d) {
      // Already sent or deleted elsewhere is as good as discarded.
      const there = await assertSameDraft(user.id, gmail, d.key, d.base).then(() => true, (e: unknown) => (e instanceof HttpError && e.code === 'E_DRAFT_GONE' ? false : Promise.reject(e)));
      if (!there) return void (await freeSlot(user.id, d.key));
    } else {
      const now = await gmail.getDraft(d.id).catch(gone);
      if (now && now.id !== d.version) throw changedDraft();
    }
    if (id) await gmail.deleteDraft(id).catch(gone);
    if (key) await freeSlot(user.id, key);
  });
}
