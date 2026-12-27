import type { PushNote } from '@prisma/client';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { requireSelf, signedInEmail } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseWith } from '@/lib/http';
import { QUOTA_COST } from '@/lib/limits';
import { mailPushes, newMail, type NewMail } from '@/lib/new-mail';
import { addQuota } from '@/lib/settings';
import { NEWS_COOKIE, WATCH_PATH } from '@/lib/news-cookie';
import { askDatabase, openWatch, remember, sealWatch, WATCH_COOKIE, type Watch } from '@/lib/watch';

export const maxDuration = 30;

/** The app asks every 45 seconds, and its built-in browser answers from memory for this long, so every other time. */
const REUSE_S = 80;

type Note = Pick<PushNote, 'title' | 'body' | 'url' | 'tag'>;
const brief = ({ title, body, url, tag }: Note): Note => ({ title, body, url, tag });

/** Notes since `after`, without the replies Gmail already announced. Those are written down, so the reply check knows too. */
async function notesFor(user: string, after: string, told: Watch['told'], mail: readonly NewMail[]) {
  const [notes, contacts] = await Promise.all([
    prisma.pushNote.findMany({ where: { userId: user, createdAt: { gt: new Date(after) } }, orderBy: { createdAt: 'desc' }, take: 20 }),
    told.length ? prisma.contact.findMany({ where: { gmailThreadId: { in: told.map(([t]) => t) }, assignedToId: user }, select: { id: true, gmailThreadId: true } }) : [],
  ]);
  const now = new Set(mail.map((m) => m.thread));
  const at = new Map(told);
  const announced = contacts.map((c) => ({ tag: `contact-${c.id}`, thread: c.gmailThreadId!, at: new Date(at.get(c.gmailThreadId!)!) }));
  // The reply check got there first: keep its note, which says more, and leave out the plain email.
  const covered = new Set(announced.filter((a) => now.has(a.thread) && notes.some((n) => n.tag === a.tag)).map((a) => a.thread));
  const quiet = new Set(announced.filter((a) => !covered.has(a.thread)).map((a) => a.tag));
  if (quiet.size) {
    const known = await prisma.pushNote.findMany({ where: { userId: user, tag: { in: [...quiet] } }, select: { tag: true, createdAt: true } });
    const missing = announced.filter((a) => quiet.has(a.tag) && !known.some((k) => k.tag === a.tag && k.createdAt >= a.at));
    if (missing.length) await prisma.pushNote.createMany({ data: missing.map((a) => ({ userId: user, title: 'New email', body: '', url: `/mail/${a.thread}`, tag: a.tag, createdAt: a.at })) });
  }
  return { next: notes[0]?.createdAt, notes: notes.filter((n) => !quiet.has(n.tag)).reverse().map(brief), covered };
}

/**
 * What happened since the desktop app last looked. The first look only says where to start from. New email comes straight from
 * Gmail; the database is asked only when `askDatabase` says so, and sleeps the rest of the time.
 */
export const GET = handle(async (req: Request) => {
  const after = parseWith(z.iso.datetime().nullable(), new URL(req.url).searchParams.get('after'));
  const email = await signedInEmail();
  if (!email) throw new HttpError(401, 'Sign in required');
  const jar = await cookies();
  const now = new Date();
  const had = openWatch(jar.get(WATCH_COOKIE)?.value, email);
  const ask = !after || !had || askDatabase(had.asked, Number(jar.get(NEWS_COOKIE)?.value) || 0, now);

  let watch: Watch;
  if (ask) {
    const user = await requireSelf();
    const same = after && had?.user === user.id ? had : null;
    watch = { user: user.id, email, gmail: user.gmailConnected ? user.encryptedRefreshToken : null, seen: same?.seen ?? null, asked: now.getTime(), told: same?.told ?? [] };
  } else watch = had;

  const found = watch.gmail ? await newMail(watch.gmail, watch.seen) : { seen: null, mail: [], total: 0 };
  watch = { ...watch, seen: found.seen, told: found.mail.length ? remember(watch.told, found.mail.map((m) => m.thread), now.getTime()) : watch.told };

  let mail = found.mail;
  let notes: Note[] = [];
  let next: Date | string = after ?? now;
  if (ask && after) {
    const news = await notesFor(watch.user, after, watch.told, mail);
    mail = mail.filter((m) => !news.covered.has(m.thread));
    notes = news.notes;
    next = news.next ?? after;
    // Roughly what the looks in between cost, which nobody wrote down.
    if (had && watch.gmail) await addQuota(Math.min(1_000, Math.ceil((now.getTime() - had.asked) / (REUSE_S * 1000))) * QUOTA_COST.historyList);
  }
  notes = [...notes, ...mailPushes(mail, found.total - (found.mail.length - mail.length))];

  // Only when it changed: a new cookie makes the app forget the answer it would have reused.
  if (ask || watch.seen !== had?.seen) jar.set(WATCH_COOKIE, sealWatch(watch), { httpOnly: true, secure: process.env.NEXTAUTH_URL?.startsWith('https://') ?? false, sameSite: 'lax', path: WATCH_PATH, maxAge: 30 * 86_400 });
  // Only "nothing new" may be reused, and only by whoever is signed in now.
  return ok({ next, notes }, { headers: { 'Cache-Control': after && !notes.length ? `private, max-age=${REUSE_S}` : 'no-store', Vary: 'Cookie' } });
});
