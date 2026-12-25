import type { Prisma } from '@prisma/client';
import { HttpError } from './http';
import { KINDS, TEAM, type Kind } from './kind';

export interface Ranked {
  role: string;
  leads: Kind[];
}

/** Teams this person runs: all of them for an admin, the listed ones for a lead, none for a POC. */
export const ledKinds = (u: Ranked): Kind[] => KINDS.filter((k) => u.role === 'ADMIN' || u.leads.includes(k));
export const canLead = (u: Ranked, kind: Kind): boolean => ledKinds(u).includes(kind);

export function assertLead(u: Ranked, kind: Kind): void {
  if (!canLead(u, kind)) throw new HttpError(403, `Only ${TEAM[kind].name} leads and admins can do this`);
}
export function assertAnyLead(u: Ranked): void {
  if (!ledKinds(u).length) throw new HttpError(403, 'Only team leads and admins can do this');
}

/** Contacts someone may see and act on: everyone's in the teams they lead, their own everywhere else. */
export const visibleTo = (u: Ranked & { id: string }): Prisma.ContactWhereInput =>
  u.role === 'ADMIN' ? {} : { OR: [{ assignedToId: u.id }, { kind: { in: ledKinds(u) } }] };

/**
 * Contacts someone may open to read the emails and chat: the ones above, plus any they were tagged on.
 * Admins are handled apart, because Prisma drops an empty filter inside OR instead of letting everything through.
 */
export const openTo = (u: Ranked & { id: string }): Prisma.ContactWhereInput =>
  u.role === 'ADMIN' ? {} : { OR: [visibleTo(u), { notices: { some: { userId: u.id, tagged: true } } }] };

/** Team tabs to show: teams they lead or have contacts in. Someone with neither yet sees both. */
export function teamsFor(u: Ranked, hasContactsIn: readonly Kind[]): Kind[] {
  const led = ledKinds(u);
  const own = KINDS.filter((k) => led.includes(k) || hasContactsIn.includes(k));
  return own.length ? own : [...KINDS];
}
