import type { Prisma, ScheduledMail, User } from '@prisma/client';
import { z } from 'zod';
import { fileInfo } from './chat-files';
import { withGmail, writeBack } from './conversation';
import { copiesSchema } from './copies';
import { prisma } from './db';
import { assertSameDraft, dropDraft, leftOver, slotOf } from './draft-slot';
import { HttpError } from './http';
import { answerMail } from './inbox';
import { assertPicked, fileIds } from './mail-files';
import { pushTo } from './push';
import { badTime } from './ready';
import { visibleTo } from './roles';
import { threadId } from './thread-id';
import { assertMayWriteTo, hasWords, newMailFields, writeNew } from './write-mail';

/** How many one person can have waiting. */
const MOST = 100;
const STALE_MS = 10 * 60_000;
const BATCH = 100;

const written = z.string().trim().min(1, 'Write something first').max(10_000);
const common = { text: written, files: fileIds.default([]), sign: z.boolean().default(false), ...copiesSchema };
/** The three ways to write an email yourself, each just as its own Send button would post it. */
export const mailSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('new'), ...newMailFields, ...common, text: z.string().trim().max(10_000) }).refine(hasWords, 'Write something first'),
  z.object({ type: z.enum(['reply', 'followup']), contact: z.string().min(1).max(64), lastId: z.string().min(1).max(100), ...common }),
  z.object({ type: z.literal('mail'), thread: threadId, lastId: threadId, ...common }),
]);
export type OwnMail = z.infer<typeof mailSchema>;

const kept = (s: ScheduledMail): OwnMail => mailSchema.parse(s.mail);

/** What its unfinished version is kept under in the browser. */
export const draftOf = (m: OwnMail) => (m.type === 'new' ? `new.${m.id}` : m.type === 'mail' ? `mail.${m.thread}` : m.contact);

function send(user: User, m: OwnMail): Promise<{ to: string }> {
  const copies = { cc: m.cc, bcc: m.bcc };
  if (m.type === 'new') return writeNew(user, { ...m, copies });
  if (m.type === 'mail') return answerMail(user, m.thread, m.text, m.lastId, copies, m.files, m.sign);
  return writeBack(user, m.contact, m.type, m.text, m.lastId, copies, m.files, m.sign);
}

/** Says no now to what could never go, instead of tomorrow morning. Everything is checked again when it goes. */
async function check(user: User, m: OwnMail): Promise<void> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  if (m.type === 'new') {
    await assertMayWriteTo(user, m.to);
  } else if (m.type !== 'mail' && !(await prisma.contact.count({ where: { AND: [{ id: m.contact, assignedToId: user.id }, visibleTo(user)] } }))) {
    throw new HttpError(403, "Only this contact's POC can write to them, because it goes out from their inbox");
  }
  await assertPicked(user.id, m.files);
}
function assertTime(user: User, at: Date) {
  const wrong = badTime(at, new Date(), user.timezone);
  if (wrong) throw new HttpError(400, wrong, 'E_BAD_TIME');
}

export async function schedule(user: User, o: { mail: OwnMail; at: Date; who: string; subject: string; draft?: string }): Promise<{ draftLeft?: boolean }> {
  assertTime(user, o.at);
  await check(user, o.mail);
  if ((await prisma.scheduledMail.count({ where: { userId: user.id } })) >= MOST) throw new HttpError(409, `You can have ${MOST} emails scheduled at once`);
  const draft = draftOf(o.mail);
  if (o.draft) await withGmail(user, (gmail) => assertSameDraft(user.id, gmail, draft, o.draft));
  const { count } = await prisma.scheduledMail.createMany({
    data: { userId: user.id, draft, who: o.who, subject: o.mail.type === 'new' ? o.mail.subject : o.subject, mail: o.mail satisfies Prisma.InputJsonValue, files: o.mail.files, at: o.at },
    skipDuplicates: true,
  });
  if (!count) throw new HttpError(409, 'You already have one scheduled here. Find it under Scheduled', 'E_ALREADY_SCHEDULED');
  // Otherwise it could be sent from Gmail as well.
  return (await slotOf(user.id, draft)) ? leftOver(await withGmail(user, (gmail) => dropDraft(user.id, gmail, draft))) : {};
}

export async function listScheduled(userId: string) {
  const all = await prisma.scheduledMail.findMany({ where: { userId }, orderBy: { at: 'asc' } });
  return all.map((s) => {
    const m = kept(s);
    return { id: s.id, draft: s.draft, who: s.who, subject: s.subject, text: m.text, files: s.files.length, at: s.at, sending: !!s.startedAt && !s.problem, problem: s.problem, outdated: !!s.problem?.startsWith('A new email came in'), page: m.type === 'new' ? null : m.type === 'mail' ? `/mail/${m.thread}` : `/c/${m.contact}` };
  });
}

/** Contacts whose next email is already set, so they aren't waiting on anyone. Someone who wrote back after that is. */
export async function settledContacts(userId: string): Promise<Prisma.ContactWhereInput[]> {
  const all = await prisma.scheduledMail.findMany({ where: { userId, problem: null }, select: { draft: true, createdAt: true } });
  return all.map((s) => ({ id: s.draft, OR: [{ lastReplyAt: null }, { lastReplyAt: { lte: s.createdAt } }] }));
}
/** Ones that didn't go, which their writer has to look at. */
export const failedCount = (userId: string) => prisma.scheduledMail.count({ where: { userId, problem: { not: null } } });

const gone = () => new HttpError(409, 'That email is already on its way, or was taken back', 'E_GONE');
/** Not while Gmail has it. */
const still = (userId: string, id: string) => ({ id, userId, OR: [{ startedAt: null }, { problem: { not: null } }] }) satisfies Prisma.ScheduledMailWhereInput;

export async function moveTo(user: User, id: string, at: Date): Promise<void> {
  assertTime(user, at);
  if (!(await prisma.scheduledMail.updateMany({ where: still(user.id, id), data: { at, problem: null, startedAt: null } })).count) throw gone();
}

/** Takes it back and returns everything needed to put the draft where it was. */
export async function takeBack(user: User, id: string) {
  const s = await prisma.scheduledMail.findFirst({ where: { id, userId: user.id } });
  if (!s || !(await prisma.scheduledMail.deleteMany({ where: still(user.id, id) })).count) throw gone();
  const m = kept(s);
  return { draft: s.draft, text: m.text, cc: m.cc, bcc: m.bcc, files: await prisma.chatFile.findMany({ where: { id: { in: s.files }, ownerId: user.id }, ...fileInfo }), ...(m.type === 'new' ? { to: m.to, subject: m.subject, forward: m.forward } : {}) };
}

/** Hands one to Gmail. Whoever sets `startedAt` sends it, so two runs can't both. By itself it is only ever tried once. */
async function hand(user: User, s: ScheduledMail, again = false): Promise<{ problem: string | null } | null> {
  const mine = await prisma.scheduledMail.updateMany({ where: again ? still(user.id, s.id) : { id: s.id, startedAt: null, problem: null, at: { lte: new Date() } }, data: { startedAt: new Date(), problem: null } });
  if (!mine.count) return null;
  const m = kept(s);
  try {
    const { contacts } = m.type === 'new' ? await assertMayWriteTo(user, m.to) : { contacts: [] };
    if (contacts.some((c) => c.sentAt && c.sentAt > s.createdAt)) throw new HttpError(409, 'They were emailed from SPARK after you wrote this');
    await send(user, m);
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    await prisma.scheduledMail.updateMany({ where: { id: s.id }, data: { problem } });
    return { problem };
  }
  await prisma.scheduledMail.deleteMany({ where: { id: s.id } });
  return { problem: null };
}

export async function sendNow(user: User, id: string): Promise<void> {
  const s = await prisma.scheduledMail.findFirst({ where: { id, userId: user.id } });
  const done = s && (await hand(user, s, true));
  if (!done) throw gone();
  if (done.problem) throw new HttpError(409, done.problem, 'E_NOT_SENT');
}

const tell = (s: ScheduledMail, problem: string) => pushTo([s.userId], { title: `Not sent to ${s.who}`, body: problem, url: '/?box=scheduled', tag: `scheduled-${s.id}` });

/** Everything whose time has come. One at a time for each person. */
export async function sendDue(now = new Date()): Promise<{ sent: number; failed: number }> {
  // Cut off halfway: Gmail may have it, so it is never tried again by itself.
  const stuck = { startedAt: { lt: new Date(now.getTime() - STALE_MS) }, problem: null };
  for (const s of await prisma.scheduledMail.findMany({ where: stuck })) {
    const problem = 'SPARK was cut off while sending this. Check your Sent folder before you send it again';
    if ((await prisma.scheduledMail.updateMany({ where: { id: s.id, ...stuck }, data: { problem } })).count) await tell(s, problem);
  }
  const due = await prisma.scheduledMail.findMany({ where: { at: { lte: now }, startedAt: null, problem: null, user: { disabled: false } }, orderBy: { at: 'asc' }, take: BATCH, include: { user: true } });
  const people = Map.groupBy(due, (s) => s.userId);
  const total = { sent: 0, failed: 0 };
  await Promise.all(
    [...people.values()].map(async (mine) => {
      for (const { user, ...s } of mine) {
        const done = await hand(user, s);
        if (!done) continue;
        total[done.problem ? 'failed' : 'sent']++;
        if (done.problem) await tell(s, done.problem);
      }
    }),
  );
  return total;
}
