import type { User } from '@prisma/client';
import { withGmail } from './conversation';
import { prisma } from './db';
import { GmailError, type GmailClient } from './gmail';
import { headerValue, nameOf } from './gmail-parse';
import { pushTo, type Push } from './push';
import { getSetting } from './settings';
import { visibleTo } from './roles';
import { receivedAt } from './tracker';

/** More than this at once, such as after a night away, makes one notification. */
const EACH = 3;
const READ = 20;

interface NewMail {
  thread: string;
  from: string;
  subject: string;
  contact: string | null;
}
export function mailPushes(mail: readonly NewMail[], total: number): Push[] {
  if (total > EACH) return [{ title: `${total} new emails`, body: [...new Set(mail.map((m) => m.from))].slice(0, EACH).join(', '), url: '/', tag: 'mail' }];
  // A contact's tag is the one a reply gets, which is how the tracker knows it was already announced.
  return mail.map((m) => ({ title: m.from, body: m.subject, url: m.contact ? `/c/${m.contact}` : `/mail/${m.thread}`, tag: m.contact ? `contact-${m.contact}` : `mail-${m.thread}` }));
}

const fresh = (labels?: string[] | null) => !!labels?.includes('INBOX') && labels.includes('UNREAD') && !labels.includes('SPAM') && !labels.includes('TRASH');

async function read(gmail: GmailClient, ids: readonly string[]) {
  const all = await Promise.all(ids.map((id) => gmail.getMessageHeaders(id).catch((e: unknown) => (e instanceof GmailError && e.kind === 'other' ? null : Promise.reject(e)))));
  // Read or archived since, on a phone for example.
  return all.flatMap((m) => (m?.threadId && fresh(m.labelIds) ? [{ thread: m.threadId, from: nameOf(headerValue(m.payload, 'From')), subject: headerValue(m.payload, 'Subject') || '(no subject)', at: receivedAt(m.internalDate) }] : []));
}

/**
 * Notify someone of what reached their inbox since the last look. Runs when their app asks for news, so only while it is
 * open. Never fails: news from SPARK itself must still get through when Gmail doesn't answer.
 */
export async function announceNewMail(user: User): Promise<void> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) return;
  const key = `mailSeen:${user.id}`;
  try {
    await withGmail(user, async (gmail) => {
      const seen = await getSetting(key);
      const news = seen ? await gmail.addedSince(seen) : null;
      // The first look, or so long ago that Gmail no longer knows: start from now.
      if (!seen || !news) {
        const value = await gmail.historyId();
        return void (await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } }));
      }
      if (news.historyId === seen) return;
      const ids = [...new Set(news.added.filter((m) => m.id && fresh(m.labelIds)).map((m) => m.id!))];
      const mail = await read(gmail, ids.slice(-READ));
      // Whoever moves the marker announces it, so two computers asking at once don't both do it.
      const mine = await prisma.setting.updateMany({ where: { key, value: seen }, data: { value: news.historyId } });
      if (!mine.count || !mail.length) return;
      const contacts = await prisma.contact.findMany({ where: { AND: [{ gmailThreadId: { in: mail.map((m) => m.thread) }, assignedToId: user.id }, visibleTo(user)] }, select: { id: true, gmailThreadId: true } });
      const contactOf = new Map(contacts.map((c) => [c.gmailThreadId, c.id]));
      // The tracker may have found a contact's reply first.
      const told = await prisma.pushNote.findMany({ where: { userId: user.id, tag: { in: contacts.map((c) => `contact-${c.id}`) } }, select: { tag: true, createdAt: true } });
      const untold = mail.map((m) => ({ ...m, contact: contactOf.get(m.thread) ?? null })).filter((m) => !told.some((n) => n.tag === `contact-${m.contact}` && n.createdAt >= m.at));
      const pushes = mailPushes(untold, untold.length + Math.max(0, ids.length - READ));
      for (const p of pushes) await pushTo([user.id], p);
    });
  } catch (e) {
    process.stderr.write(`new mail: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}
