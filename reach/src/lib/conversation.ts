import type { Contact, User } from '@prisma/client';
import { z } from 'zod';
import { appendFooter, renderTemplate } from './template';
import { andOthers, NO_COPIES, tidyCopies, type Copies } from './copies';
import { prisma } from './db';
import { getCampaign, pauseEveryone, pauseUser } from './engine';
import { followUpDue } from './follow-up';
import { GmailClient, GmailError } from './gmail';
import { addressOf, attachedFiles, findPart, headerValue, isPicture, people, readableText, richBody } from './gmail-parse';
import { HttpError } from './http';
import { labelsOf, stateOf, type MailState } from './mail-actions';
import { forgetFiles, pickedFiles } from './mail-files';
import { buildMime, toBase64Url } from './mime';
import { beforeQuote, isPlainLetter } from './letter';
import { withQuote } from './quote';
import { stripQuoted } from './reply';
import { visibleTo } from './roles';
import { senderOf } from './sender';
import { addQuota } from './settings';
import { signed } from './signature';
import { isStaging } from './staging';
import { inTrash, isAutomatic, isFrom, isTeammate, openThread, receivedAt } from './tracker';

export interface Email {
  id: string;
  mine: boolean;
  /** From the POC or anyone else at HackUTD. */
  ours: boolean;
  subject: string;
  from: string;
  to: string;
  cc: string;
  at: Date;
  text: string;
  /** The sender's own formatting, unsafe until EmailBody has shown it. Null when the text says it all. */
  html: string | null;
  forwarded: boolean;
  pictures: { src: string; name: string }[];
  /** Only the names, for a window still open on the version before `files`. */
  attachments: string[];
  files: { name: string; size: number; src: string }[];
  automatic: boolean;
}
export type Raw = Awaited<ReturnType<typeof openThread>>[number];
type Threaded = Contact & { assignedTo: User | null };

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** `pictures` is the address that serves this conversation's pictures. */
export function toEmail(m: Raw, poc: Pick<User, 'email'>, contactEmail: string, pictureUrl: string): Email {
  const full = readableText(m.payload).trim();
  const mine = isFrom(m, poc);
  const forwarded = /^\s*fwd?:/i.test(headerValue(m.payload, 'Subject'));
  const files = attachedFiles(m.payload);
  const { html: whole, pictures } = richBody(m.payload, (part) => `${pictureUrl}?m=${m.id}&p=${part}`);
  // What they answered is on the page already.
  const html = whole && mine && !forwarded ? beforeQuote(whole) : whole;
  return {
    id: m.id ?? '',
    mine,
    ours: mine || isTeammate(m, contactEmail),
    subject: headerValue(m.payload, 'Subject'),
    from: headerValue(m.payload, 'From'),
    to: headerValue(m.payload, 'To'),
    cc: headerValue(m.payload, 'Cc'),
    at: receivedAt(m.internalDate),
    text: (!forwarded && stripQuoted(full).replace(/\n{3,}/g, '\n\n').trim()) || full,
    // What SPARK wrote says the same as its text, once the quote under it is gone. A forward is all about what is under it.
    html: html && !(mine && !forwarded && isPlainLetter(html)) ? html : null,
    forwarded,
    pictures,
    attachments: files.map((f) => f.name),
    files: files.map((f) => ({ name: f.name, size: f.size, src: `${pictureUrl}?m=${m.id}&p=${f.part}` })),
    automatic: isAutomatic(m),
  };
}

/** Whoever else is on the email a reply would answer, or nobody when there is none. */
export function othersOn(emails: readonly Email[], me: string): string[] {
  const theirs = emails.filter((e) => !e.ours && !e.automatic).at(-1);
  if (!theirs) return [];
  const all = [...people(theirs.to), ...people(theirs.cc)].map(addressOf).filter((a) => a.includes('@') && a !== me.toLowerCase() && a !== addressOf(theirs.from));
  return [...new Set(all)];
}

const gmailProblem = (e: GmailError) =>
  new HttpError(e.kind === 'rate_limit' ? 429 : 502, e.kind === 'auth' ? "This POC's Gmail needs to be connected again from the Inbox" : isStaging() ? e.message : `Gmail said: ${e.message}`, `E_GMAIL_${e.kind.toUpperCase()}`);

/** Run something against the POC's Gmail, count its quota, and turn Gmail's errors into something readable. */
export async function withGmail<T>(poc: User, work: (gmail: GmailClient) => Promise<T>): Promise<T> {
  const gmail = GmailClient.forRefreshToken(poc.encryptedRefreshToken!);
  try {
    return await work(gmail);
  } catch (e) {
    throw e instanceof GmailError ? gmailProblem(e) : e;
  } finally {
    await addQuota(gmail.units);
  }
}

/** The whole conversation, read from the POC's Gmail, and where it is there. Only this one thread, never the rest of the inbox. */
export async function readThread(c: Threaded): Promise<{ emails: Email[]; state: MailState | null; labels: string[] }> {
  const poc = c.assignedTo;
  if (!c.gmailThreadId) return { emails: [], state: null, labels: [] };
  if (!poc?.encryptedRefreshToken || !poc.gmailConnected) throw new HttpError(409, `${poc?.name || 'The POC'} has to connect Gmail before these emails can be shown`, 'E_GMAIL_NOT_CONNECTED');
  // A conversation means they were emailed, so there is an address.
  const email = c.email!;
  const thread = { id: c.id, email, gmailThreadId: c.gmailThreadId };
  const messages = await withGmail(poc, (gmail) => openThread(poc, thread, gmail));
  return { emails: messages.map((m) => toEmail(m, poc, email, `/api/contacts/${c.id}/picture`)), state: messages.length ? stateOf(messages) : null, labels: labelsOf(messages) };
}
export const readConversation = async (c: Threaded): Promise<Email[]> => (await readThread(c)).emails;

/** Vercel can't answer with more than about 4.5 MB. */
const MAX_PICTURE = 4_000_000;

export const pictureQuery = z.object({ m: z.string().regex(/^\w{1,64}$/), p: z.string().regex(/^[\d.]{1,32}$/) });

/** In pieces, because Vercel only limits answers that come in one. */
function inPieces(data: Buffer): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(c) {
      if (at >= data.length) return c.close();
      c.enqueue(new Uint8Array(data.subarray(at, (at += 1_000_000))));
    },
  });
}

/** One picture or file out of this conversation, and nothing else from the POC's inbox. */
export async function readPicture(poc: User | null, threadId: string | null, messageId: string, partId: string): Promise<Response> {
  const missing = new HttpError(404, "This file isn't here any more");
  if (!threadId || !poc?.encryptedRefreshToken || !poc.gmailConnected) throw missing;
  return withGmail(poc, async (gmail) => {
    const m = await gmail.getMessage(messageId);
    const part = m.threadId === threadId ? findPart(m.payload, partId) : undefined;
    if (!part || (!isPicture(part) && !part.filename)) throw missing;
    const data = Buffer.from(part.body?.data ?? (part.body?.attachmentId ? await gmail.getAttachment(messageId, part.body.attachmentId) : ''), 'base64url');
    if (!data.length) throw missing;
    // Never shown by the browser itself: it comes from a stranger, whatever it says it is.
    if (!isPicture(part)) return new Response(inPieces(data), { headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, no-store' } });
    if (data.length > MAX_PICTURE) throw new HttpError(413, 'This picture is too big to show. Open it in Gmail');
    return new Response(data, { headers: { 'Content-Type': part.mimeType!.toLowerCase(), 'Content-Disposition': 'inline', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, max-age=86400' } });
  });
}

/** After ten minutes an unconfirmed send that still isn't in the thread clearly never left. */
const CLAIM_MS = 10 * 60_000;

/** One send per state of the conversation, so a double click or two open tabs can't write twice. */
export async function claim(key: string, userId: string): Promise<boolean> {
  await prisma.processedMessage.deleteMany({ where: { id: key, createdAt: { lt: new Date(Date.now() - CLAIM_MS) } } });
  const res = await prisma.processedMessage.createMany({ data: [{ id: key, userId }], skipDuplicates: true });
  return res.count === 1;
}

/** Gmail said no to an email written by hand. Frees the claim, unless the email may have left after all. */
export async function gmailRefused(user: User, e: unknown, key: string): Promise<void> {
  const kind = e instanceof GmailError ? e.kind : 'other';
  // Gmail may have taken it. Keep the claim, so it can't go out twice.
  if (kind === 'ambiguous') throw new HttpError(502, 'Lost contact with Gmail while sending. Check your Sent folder before trying again', 'E_GMAIL_AMBIGUOUS');
  await prisma.processedMessage.deleteMany({ where: { id: key } });
  if (kind === 'auth') {
    await prisma.user.update({ where: { id: user.id }, data: { gmailConnected: false } });
    await pauseUser(user, 'gmail auth expired');
  }
  if (kind === 'suspicious') await pauseEveryone(`Gmail flagged ${user.email}: ${(e as Error).message}`, 'gmail');
}

/**
 * Answer someone, or follow up when they went quiet. Goes out right away, from the POC's own inbox, in the same
 * conversation, whether or not automatic sending is on: this is their own mail, like in Gmail. `lastId` is the newest email the POC was looking at: if another has come in since, nothing is sent.
 */
export async function writeBack(user: User, contactId: string, type: 'reply' | 'followup', text: string, lastId: string, copies: Copies = NO_COPIES, fileIds: readonly string[] = [], sign = false): Promise<{ to: string }> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(400, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  const before = await prisma.contact.findFirst({ where: { AND: [{ id: contactId, assignedToId: user.id }, visibleTo(user)] } });
  if (!before) throw new HttpError(403, "Only this contact's POC can write to them, because it goes out from their inbox");
  if (!before.gmailThreadId) throw new HttpError(409, 'They have not been emailed from SPARK yet');
  const threadId = before.gmailThreadId;
  const address = before.email!;
  const files = await pickedFiles(user.id, fileIds);

  return withGmail(user, async (gmail) => {
    const messages = await openThread(user, { id: contactId, email: address, gmailThreadId: threadId }, gmail);
    const last = messages.at(-1);
    if (!last?.id || last.id !== lastId) throw new HttpError(409, 'A new email came in since you opened this. Have a look before you send', 'E_CHANGED');
    // A reply would sit in the inbox by itself, with everything before it in Trash.
    if (inTrash(last)) throw new HttpError(409, 'This conversation is in your Trash. Move it to your inbox first');
    // openThread may just have found a reply, an opt-out or a bounce.
    const c = await prisma.contact.findUniqueOrThrow({ where: { id: contactId } });
    if (c.status === 'OPTED_OUT') throw new HttpError(409, 'They asked not to be emailed again');
    if (c.status === 'BOUNCED') throw new HttpError(409, 'This address bounced, so nothing would arrive');

    const human = messages.filter((m) => !isFrom(m, user) && !isTeammate(m, address) && !isAutomatic(m)).at(-1);
    let to = address;
    if (type === 'reply') {
      if (c.status !== 'REPLIED' || !human) throw new HttpError(409, "They haven't replied yet");
      to = addressOf(headerValue(human.payload, 'From'));
    } else {
      const due = followUpDue(c);
      if (!due) throw new HttpError(409, c.status === 'REPLIED' ? 'They wrote back, so this needs a reply and not a follow-up' : 'No follow-up is due here');
      if (due > new Date()) throw new HttpError(409, 'It is too soon for another follow-up');
    }

    const others = type === 'reply' ? tidyCopies(copies, [to, user.email]) : NO_COPIES;
    const campaign = await getCampaign(c.kind);
    const body = type === 'followup' && campaign.footer ? appendFooter(text, campaign.mailingAddress) : await signed(user.id, text.trimEnd(), sign && type === 'reply');
    const first = oneLine(headerValue(messages[0].payload, 'Subject'));
    const messageId = oneLine(headerValue(last.payload, 'Message-ID'));
    const raw = toBase64Url(
      buildMime({
        fromName: user.name || user.email,
        fromEmail: user.email,
        to,
        ...others,
        files,
        subject: /^re:/i.test(first) ? first : `Re: ${first}`,
        ...withQuote(body, last, user.timezone),
        ...(messageId ? { inReplyTo: messageId, references: oneLine(`${headerValue(last.payload, 'References')} ${messageId}`) } : {}),
      }),
    );

    const key = `out:${contactId}:${last.id}`;
    if (!(await claim(key, user.id))) throw new HttpError(409, 'This is already being sent. If it is not in your Sent folder in ten minutes, try again', 'E_ALREADY_SENDING');
    try {
      await gmail.send(raw, threadId);
    } catch (e) {
      await gmailRefused(user, e, key);
      throw e;
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.contact.update({
        where: { id: contactId },
        data:
          type === 'reply'
            ? { answeredAt: now }
            : { followUps: { increment: 1 }, followedUpAt: now, snoozedUntil: null, lastFollowUp: now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: user.timezone }) },
      }),
      prisma.sendLog.create({ data: { userId: user.id, contactId, sentAt: now, quotaUnits: 100, result: 'ok' } }),
    ]);
    await forgetFiles(user.id, fileIds);
    return { to: andOthers(to, others) };
  });
}

/** The team's follow-up templates, filled in for this contact. */
export async function followUpTexts(c: Contact, poc: User): Promise<string[]> {
  const { followUpBody, followUpMore } = await getCampaign(c.kind);
  return [followUpBody, ...followUpMore].map((t) => renderTemplate(t, c, senderOf(poc)).trimEnd());
}
