import { createECDH, hkdfSync } from 'node:crypto';
import { sendNotification } from 'web-push';
import { prisma } from './db';
import { TEAM, type Kind } from './kind';
import { tellNews } from './live';

export interface Push {
  title: string;
  body: string;
  /** Where a click goes, inside SPARK. */
  url: string;
  /** A newer notification with the same tag replaces the older one instead of piling up. */
  tag: string;
}

/** The services browsers really use. SPARK posts to whatever address it is given, so nothing else is accepted. */
const SERVICES = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
export function isPushService(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && SERVICES.some((s) => url.hostname === s || url.hostname.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** The key pair that proves a push is from this SPARK. Worked out from ENCRYPTION_KEY, so there is nothing more to set up. */
export function vapidKeys(secret = process.env.ENCRYPTION_KEY): { publicKey: string; privateKey: string } {
  if (!secret) throw new Error('ENCRYPTION_KEY not configured');
  const ecdh = createECDH('prime256v1');
  for (let i = 0; ; i++) {
    try {
      ecdh.setPrivateKey(Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'base64'), '', `spark web push ${i}`, 32)));
      break;
    } catch {
      // Almost never: the bytes fell outside what the curve allows. Try the next ones.
    }
  }
  return { publicKey: ecdh.getPublicKey('base64url'), privateKey: ecdh.getPrivateKey().toString('base64url').padStart(43, 'A') };
}

const KEEP_MS = 2 * 86_400_000;

/** Notify these people: every browser they turned on, encrypted for it, and their desktop app when it next looks. Never fails the work that caused it. */
export async function pushTo(userIds: readonly string[], push: Push): Promise<void> {
  if (!userIds.length) return;
  try {
    const note = { ...push, title: clip(push.title, 80), body: clip(push.body, 180) };
    await prisma.pushNote.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_MS) } } });
    await prisma.pushNote.createMany({ data: userIds.map((userId) => ({ userId, ...note })) });
    // Their app picks it up right away. Without Pusher it finds it at its next look.
    await tellNews(userIds);
    const devices = await prisma.pushDevice.findMany({ where: { userId: { in: [...userIds] }, user: { disabled: false } } });
    if (!devices.length) return;
    const site = process.env.NEXTAUTH_URL ?? '';
    const vapidDetails = { subject: site.startsWith('https://') ? site : 'https://example.com', ...vapidKeys() };
    const payload = JSON.stringify(note);
    const gone: string[] = [];
    await Promise.all(
      devices.map(async (d) => {
        try {
          await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { vapidDetails, TTL: 86_400, urgency: 'high', timeout: 5_000 });
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // The browser was uninstalled or took permission back.
          if (status === 404 || status === 410) gone.push(d.id);
          else process.stderr.write(`push: ${status ? `HTTP ${status}` : e instanceof Error ? e.message : String(e)}\n`);
        }
      }),
    );
    if (gone.length) await prisma.pushDevice.deleteMany({ where: { id: { in: gone } } });
  } catch (e) {
    process.stderr.write(`push: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}

export interface Answer {
  id: string;
  who: string;
  text: string;
}
/** A few replies each get their own notification. A morning's worth gets one. */
export function replyPushes(answers: readonly Answer[]): Push[] {
  // Two emails from one contact are one piece of news.
  const latest = [...new Map(answers.map((a) => [a.id, a])).values()];
  if (latest.length <= 3) return latest.map((a) => ({ title: `${a.who} replied`, body: a.text || 'Open to read it', url: `/c/${a.id}`, tag: `contact-${a.id}` }));
  const names = latest.slice(0, 3).map((a) => a.who);
  return [{ title: `${latest.length} new replies`, body: `${names.join(', ')} and ${latest.length - 3} more`, url: '/todo', tag: 'replies' }];
}

/** Someone else is sending from these people's Gmail: tell each of them, and who it goes to. */
export async function pushToSenders(by: { id: string; name: string; email: string }, batchId: string): Promise<void> {
  const contacts = await prisma.contact.findMany({ where: { batchId, assignedToId: { not: by.id } }, select: { assignedToId: true, company: true, uni: true, name: true, email: true }, orderBy: { createdAt: 'asc' } });
  const bySender = new Map<string, string[]>();
  for (const c of contacts) if (c.assignedToId) bySender.set(c.assignedToId, [...(bySender.get(c.assignedToId) ?? []), c.company || c.name || c.uni || c.email || 'a contact']);
  for (const [userId, to] of bySender) {
    await pushTo([userId], {
      title: `${by.name || by.email} is sending ${to.length === 1 ? 'an email' : `${to.length} emails`} from your Gmail`,
      body: `To ${to.slice(0, 3).join(', ')}${to.length > 3 ? ` and ${to.length - 3} more` : ''}`,
      url: '/activity',
      tag: `sending-${batchId}`,
    });
  }
}

/** Someone's emails are waiting: tell whoever can approve them. */
export async function pushToLeads(kind: Kind, asker: { id: string; name: string; email: string }, count: number): Promise<void> {
  const leads = await prisma.user.findMany({ where: { disabled: false, id: { not: asker.id }, OR: [{ role: 'ADMIN' }, { leads: { has: kind } }] }, select: { id: true } });
  await pushTo(leads.map((l) => l.id), {
    title: `${asker.name || asker.email} needs approval`,
    body: `${count} ${TEAM[kind].name} ${count === 1 ? 'email is' : 'emails are'} waiting for you to read`,
    url: '/admin/approvals',
    tag: `approve-${kind}-${asker.id}`,
  });
}
