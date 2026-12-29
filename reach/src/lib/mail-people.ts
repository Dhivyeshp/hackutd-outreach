import type { User } from '@prisma/client';
import { withGmail } from './conversation';
import { prisma } from './db';
import { addressOf, headerValue, nameOf, people } from './gmail-parse';
import { visibleTo, type Ranked } from './roles';
import { settle, type Person } from './suggest';

/** How many recent emails are read to learn who someone writes with. Only names and addresses, never the text. */
const SENT = 40;
const RECEIVED = 20;
const AT_ONCE = 10;

/** Teammates, then the people in someone's recent email, most often first. */
export async function peopleYouKnow(user: User): Promise<Person[]> {
  const team = (await prisma.user.findMany({ where: { disabled: false, id: { not: user.id } }, orderBy: { name: 'asc' }, select: { name: true, email: true } })).map((u) => ({ name: u.name, email: u.email }));
  if (!user.gmailConnected || !user.encryptedRefreshToken) return team;
  const heads = await withGmail(user, async (gmail) => {
    const lists = await Promise.all([gmail.listMessages('in:sent', SENT), gmail.listMessages('in:inbox category:primary', RECEIVED)]);
    const ids = [...new Set(lists.flatMap((l) => l.messages.flatMap((m) => (m.id ? [m.id] : []))))];
    const out: string[] = [];
    for (let i = 0; i < ids.length; i += AT_ONCE) {
      const some = await Promise.all(ids.slice(i, i + AT_ONCE).map((id) => gmail.getMessageHeaders(id)));
      out.push(...some.flatMap((m) => ['From', 'To', 'Cc'].flatMap((h) => people(headerValue(m.payload, h)))));
    }
    return out;
  });
  return settle([...team, ...heads.map((h) => ({ name: nameOf(h), email: addressOf(h) }))], user.email);
}

/** SPARK contacts this person can see, by name, company or address. */
export async function contactsLike(user: Ranked & { id: string }, q: string): Promise<Person[]> {
  const text = { contains: q, mode: 'insensitive' as const };
  const rows = await prisma.contact.findMany({
    where: { AND: [visibleTo(user), { status: { notIn: ['DUPLICATE', 'OPTED_OUT', 'BOUNCED', 'INVALID'] }, email: { not: null } }, { OR: [{ email: text }, { name: text }, { company: text }, { uni: text }] }] },
    orderBy: { email: 'asc' },
    take: 8,
    select: { name: true, company: true, uni: true, email: true, status: true, assignedToId: true },
  });
  return rows.map((c) => ({ name: c.name || c.company || c.uni, org: c.company || c.uni, email: c.email!, first: c.status === 'PENDING' && c.assignedToId === user.id }));
}
