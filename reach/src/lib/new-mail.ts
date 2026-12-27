import { GmailClient, GmailError } from './gmail';
import { headerValue, nameOf } from './gmail-parse';
import type { Push } from './push';

/** More than this at once, such as after a night away, makes one notification. */
const EACH = 3;
const READ = 20;

export interface NewMail {
  thread: string;
  from: string;
  subject: string;
}
/** A contact's email opens on their page: `/mail/…` sends you on to it. */
export function mailPushes(mail: readonly NewMail[], total: number): Push[] {
  if (total > EACH) return [{ title: `${total} new emails`, body: [...new Set(mail.map((m) => m.from))].slice(0, EACH).join(', '), url: '/', tag: 'mail' }];
  return mail.map((m) => ({ title: m.from, body: m.subject, url: `/mail/${m.thread}`, tag: `mail-${m.thread}` }));
}

const fresh = (labels?: string[] | null) => !!labels?.includes('INBOX') && labels.includes('UNREAD') && !labels.includes('SPAM') && !labels.includes('TRASH');

async function read(gmail: GmailClient, ids: readonly string[]): Promise<NewMail[]> {
  const all = await Promise.all(ids.map((id) => gmail.getMessageHeaders(id).catch((e: unknown) => (e instanceof GmailError && e.kind === 'other' ? null : Promise.reject(e)))));
  // Read or archived since, on a phone for example.
  return all.flatMap((m) => (m?.threadId && fresh(m.labelIds) ? [{ thread: m.threadId, from: nameOf(headerValue(m.payload, 'From')), subject: headerValue(m.payload, 'Subject') || '(no subject)' }] : []));
}

/**
 * What reached someone's inbox since `seen`, asking only Gmail and never the database. Without a `seen`, or when it is too
 * long ago for Gmail to know, it starts from now. When Gmail doesn't answer nothing moves, so the next look finds it.
 */
export async function newMail(key: string, seen: string | null): Promise<{ seen: string | null; mail: NewMail[]; total: number }> {
  try {
    const gmail = GmailClient.forRefreshToken(key);
    const news = seen ? await gmail.addedSince(seen) : null;
    if (!news) return { seen: await gmail.historyId(), mail: [], total: 0 };
    const ids = [...new Set(news.added.filter((m) => m.id && fresh(m.labelIds)).map((m) => m.id!))];
    const mail = await read(gmail, ids.slice(-READ));
    return { seen: news.historyId, mail, total: mail.length + Math.max(0, ids.length - READ) };
  } catch (e) {
    process.stderr.write(`new mail: ${e instanceof Error ? e.message : String(e)}\n`);
    return { seen, mail: [], total: 0 };
  }
}
