import type { User } from '@prisma/client';
import { claim, toEmail, withGmail, type Email } from './conversation';
import { prisma } from './db';
import { assertSameDraft, dropDraft, leftOver } from './draft-slot';
import { draftPrompt, type DraftInput } from './draft-reply';
import { GmailError, type GmailClient } from './gmail';
import { andOthers, NO_COPIES, tidyCopies, type Copies } from './copies';
import { addressOf, headerValue, nameOf, people } from './gmail-parse';
import { htmlToText } from './html';
import { HttpError } from './http';
import { labelsOf, stateOf, type MailState } from './mail-actions';
import { ownChat } from './mail-chat';
import { forgetFiles, pickedFiles } from './mail-files';
import { buildMime, toBase64Url } from './mime';
import { visibleTo } from './roles';
import { withQuote } from './quote';
import { signed } from './signature';
import { isFrom, receivedAt } from './tracker';

/** Someone's own Gmail, shown to them and nobody else. What changes it is in tidy.ts. */

export const BOXES = { inbox: 'in:inbox', starred: 'is:starred', sent: 'in:sent', drafts: 'in:drafts', all: '', spam: 'in:spam', trash: 'in:trash' } as const;
export type Box = keyof typeof BOXES;
export const PAGE = 30;
/** How many conversations to ask Gmail the version of, in one call. */
const VERSIONS = 100;

type Thread = Awaited<ReturnType<GmailClient['getThreadHeaders']>>;
export interface Row extends MailState {
  id: string;
  /** Changes whenever anything in the conversation does, so an unchanged row needn't be fetched again. */
  version: string;
  who: string;
  to: string;
  count: number;
  subject: string;
  snippet: string;
  at: Date;
  draft: boolean;
  /** Ids of the Gmail labels they put on it themselves. */
  labels: string[];
  /** The SPARK contact this conversation is with, when there is one. */
  contact: string | null;
}

export function rowOf(t: Thread, me: string, contact: string | null = null): Row | null {
  const messages = (t.messages ?? []).filter((m) => !m.labelIds?.includes('TRASH') || t.messages!.every((x) => x.labelIds?.includes('TRASH')));
  const last = messages.at(-1);
  if (!t.id || !last) return null;
  const real = messages.filter((m) => !m.labelIds?.includes('DRAFT'));
  const senders = [...new Set(real.map((m) => (isFrom(m, { email: me }) ? 'me' : nameOf(headerValue(m.payload, 'From')))))];
  return {
    id: t.id,
    version: t.historyId ?? '',
    who: senders.length > 1 ? senders.map((s) => (s.includes('@') ? s.split('@')[0] : s.split(/[\s,]+/)[0])).join(', ') : (senders[0] ?? ''),
    to: people(headerValue((messages.filter((m) => isFrom(m, { email: me })).at(-1) ?? last).payload, 'To')).map(nameOf).join(', '),
    count: real.length,
    subject: headerValue(messages[0].payload, 'Subject') || '(no subject)',
    snippet: htmlToText(last.snippet ?? '').replace(/\s+/g, ' ').trim(),
    at: receivedAt(last.internalDate),
    ...stateOf(messages),
    labels: labelsOf(messages),
    draft: messages.some((m) => m.labelIds?.includes('DRAFT')),
    contact,
  };
}

const connected = (user: User) => {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail to see your inbox here', 'E_GMAIL_NOT_CONNECTED');
};

/** The conversations these emails (newest first) belong to, each once, at its newest email. */
export function byNewest(messages: readonly { id?: string | null; threadId?: string | null }[], versions: ReadonlyMap<string, string>, mailbox: string): { id: string; version: string }[] {
  const threads = new Map<string, string>();
  // A conversation Gmail gave no version for counts as changed whenever anything in the mailbox does.
  for (const m of messages) if (m.id && m.threadId && !threads.has(m.threadId)) threads.set(m.threadId, versions.get(m.threadId) ?? `${m.id}.${mailbox}`);
  return [...threads].map(([id, version]) => ({ id, version }));
}

/**
 * Just the ids of a page of conversations, newest email first. Cheap, so it can be asked for often.
 * Goes by email, because Gmail's own list of conversations puts a new reply in an October conversation back in October.
 */
export async function listBox(user: User, box: Box, search: string, page?: string, label?: string) {
  connected(user);
  return withGmail(user, async (gmail) => {
    const q = label ? '' : search || BOXES[box];
    const [first, known, mailbox, counts] = await Promise.all([gmail.listMessages(q, PAGE, page, false, label), gmail.listThreads(q, VERSIONS, undefined, label), gmail.historyId(), gmail.inboxCounts()]);
    const messages = [...first.messages];
    let next = first.nextPageToken;
    // One long conversation can fill a page of emails by itself.
    for (let more = 0; more < 3 && next && new Set(messages.map((m) => m.threadId)).size < PAGE / 2; more++) {
      const page = await gmail.listMessages(q, PAGE, next, false, label);
      messages.push(...page.messages);
      next = page.nextPageToken;
    }
    return { threads: byNewest(messages, new Map(known.threads.flatMap((t) => (t.id && t.historyId ? [[t.id, t.historyId]] : []))), mailbox), next: next ?? null, counts };
  });
}

/** What the list shows for these conversations. */
export async function rowsFor(user: User, ids: readonly string[]): Promise<Row[]> {
  connected(user);
  const contacts = await prisma.contact.findMany({ where: { AND: [{ gmailThreadId: { in: [...ids] }, assignedToId: user.id }, visibleTo(user)] }, select: { id: true, gmailThreadId: true } });
  const contactOf = new Map(contacts.map((c) => [c.gmailThreadId, c.id]));
  return withGmail(user, async (gmail) => {
    const rows: Row[] = [];
    // Ten at a time: quick, without running into Gmail's limit per second.
    for (let i = 0; i < ids.length; i += 10) {
      const some = await Promise.all(ids.slice(i, i + 10).map((id) => gmail.getThreadHeaders(id).catch((e: unknown) => (e instanceof GmailError && e.kind === 'other' ? null : Promise.reject(e)))));
      rows.push(...some.flatMap((t) => (t && rowOf(t, user.email, contactOf.get(t.id ?? '') ?? null)) || []));
    }
    return rows;
  });
}

export const countsFor = async (user: User) => {
  connected(user);
  return withGmail(user, (gmail) => gmail.inboxCounts());
};

/** Who an answer goes to: whoever wrote last, or whoever you wrote to when nobody has answered. `others` are the rest of the people on it. */
export function answerTo(messages: readonly Parameters<typeof isFrom>[0][], me: string): { to: string; others: string[] } | null {
  const last = messages.at(-1);
  if (!last) return null;
  const theirs = messages.filter((m) => !isFrom(m, { email: me })).at(-1);
  const base = theirs ?? last;
  const all = [...people(headerValue(base.payload, 'To')), ...people(headerValue(base.payload, 'Cc'))].map(addressOf).filter((a) => a.includes('@') && a !== me.toLowerCase());
  const to = theirs ? addressOf(headerValue(theirs.payload, 'Reply-To') || headerValue(theirs.payload, 'From')) : all[0];
  return to?.includes('@') ? { to, others: [...new Set(all)].filter((a) => a !== to) } : null;
}

const openMail = async (gmail: GmailClient, id: string) => {
  const all = await gmail.getThread(id);
  const kept = all.filter((m) => !m.labelIds?.includes('DRAFT') && !m.labelIds?.includes('TRASH'));
  // A draft nobody has sent yet, or a deleted conversation, is still worth reading.
  return { messages: kept.length ? kept : all, writable: kept.length > 0, drafted: all.some((m) => m.labelIds?.includes('DRAFT') && !m.labelIds.includes('TRASH')) };
};

interface Mail {
  subject: string;
  emails: Email[];
  lastId: string | null;
  answer: { to: string; others: string[] } | null;
  contact: string | null;
  state: MailState;
  labels: string[];
  /** There is an unsent draft in it, to ask gmail-drafts.ts about. */
  drafted: boolean;
  /** The same request the AI button makes, to paste into another AI. */
  prompt: string | null;
}

/** What an AI needs to write the next email here. There is no private note to go with ordinary mail. */
export function draftInput(user: Pick<User, 'name' | 'email'>, mail: Pick<Mail, 'subject' | 'emails' | 'answer'>): DraftInput {
  if (!mail.answer) throw new HttpError(409, "There's nobody to reply to here");
  const theirs = mail.emails.filter((e) => !e.mine).at(-1);
  return { sender: user.name || user.email, org: '', name: theirs ? nameOf(theirs.from) : mail.answer.to, notes: '', subject: mail.subject, emails: mail.emails };
}

export async function readMail(user: User, id: string, pictures = `/api/mail/${id}/picture`): Promise<Mail> {
  connected(user);
  const contact = await contactFor(user, id);
  return withGmail(user, async (gmail) => {
    const { messages, writable, drafted } = await openMail(gmail, id);
    if (!messages.length) throw new HttpError(404, "This email isn't in your Gmail any more");
    const mail = {
      subject: headerValue(messages[0].payload, 'Subject') || '(no subject)',
      emails: messages.map((m) => toEmail(m, user, '', pictures)),
      lastId: messages.at(-1)?.id ?? null,
      answer: writable ? answerTo(messages, user.email) : null,
      contact,
      state: stateOf(messages),
      labels: labelsOf(messages),
      drafted,
    };
    return { ...mail, prompt: mail.answer && draftPrompt(draftInput(user, mail)) };
  });
}

const contactFor = async (user: User, threadId: string) =>
  (await prisma.contact.findFirst({ where: { AND: [{ gmailThreadId: threadId, assignedToId: user.id }, visibleTo(user)] }, select: { id: true } }))?.id ?? null;

/** The chat about one of your emails, made on its first message. Asking Gmail first proves the email is yours and gives its subject. */
export async function startChat(user: User, id: string) {
  const had = await ownChat(user, id);
  if (had) return had;
  connected(user);
  const row = await withGmail(user, async (gmail) => rowOf(await gmail.getThreadHeaders(id), user.email));
  if (!row) throw new HttpError(404, "This email isn't in your Gmail any more");
  const where = { ownerId: user.id, threadId: id };
  return prisma.mailChat.upsert({ where: { ownerId_threadId: where }, create: { ...where, subject: row.subject.slice(0, 200) }, update: {} });
}

/** Answer an ordinary email from your own inbox. Conversations with SPARK contacts are answered on the contact's page, where they are tracked. */
export async function answerMail(user: User, id: string, text: string, lastId: string, copies: Copies = NO_COPIES, fileIds: readonly string[] = [], sign = false, draft?: string): Promise<{ to: string; draftLeft?: boolean }> {
  connected(user);
  if (await prisma.contact.findFirst({ where: { gmailThreadId: id, assignedToId: user.id }, select: { id: true } })) throw new HttpError(409, 'This is one of your SPARK contacts. Open them to reply');
  const files = await pickedFiles(user.id, fileIds);
  const body = await signed(user.id, text, sign);
  return withGmail(user, async (gmail) => {
    const { messages, writable } = await openMail(gmail, id);
    const last = messages.at(-1);
    if (!writable || !last?.id || last.id !== lastId) throw new HttpError(409, 'A new email came in since you opened this. Have a look before you send', 'E_CHANGED');
    await assertSameDraft(user.id, gmail, `mail.${id}`, draft);
    const answer = answerTo(messages, user.email);
    if (!answer) throw new HttpError(409, "There's nobody to reply to here");
    const others = tidyCopies(copies, [answer.to, user.email]);
    const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();
    const subject = oneLine(headerValue(messages[0].payload, 'Subject')) || '(no subject)';
    const messageId = oneLine(headerValue(last.payload, 'Message-ID'));
    const raw = toBase64Url(
      buildMime({
        fromName: user.name || user.email,
        fromEmail: user.email,
        to: answer.to,
        ...others,
        files,
        subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
        ...withQuote(body, last, user.timezone),
        personal: true,
        ...(messageId ? { inReplyTo: messageId, references: oneLine(`${headerValue(last.payload, 'References')} ${messageId}`) } : {}),
      }),
    );
    const key = `mail:${user.id}:${last.id}`;
    if (!(await claim(key, user.id))) throw new HttpError(409, 'This is already being sent. If it is not in your Sent folder in ten minutes, try again', 'E_ALREADY_SENDING');
    try {
      await gmail.send(raw, id);
    } catch (e) {
      // Gmail may have taken it. Keep the claim, so it can't go out twice.
      if (e instanceof GmailError && e.kind === 'ambiguous') throw new HttpError(502, 'Lost contact with Gmail while sending. Check your Sent folder before trying again', 'E_GMAIL_AMBIGUOUS');
      await prisma.processedMessage.deleteMany({ where: { id: key } });
      throw e;
    }
    const dropped = await dropDraft(user.id, gmail, `mail.${id}`);
    await forgetFiles(user.id, fileIds);
    return { to: andOthers(answer.to, others), ...leftOver(dropped) };
  });
}
