import type { Prisma } from '@prisma/client';
import { HttpError } from './http';
import { KINDS, TEAM, type Kind } from './kind';

export interface Ranked {
  role: string;
  leads: Kind[];
  teams: Kind[];
}

/** Teams this person runs: all of them for an admin, the listed ones for a lead, none for a POC. */
export const ledKinds = (u: Ranked): Kind[] => KINDS.filter((k) => u.role === 'ADMIN' || u.leads.includes(k));
export const canLead = (u: Ranked, kind: Kind): boolean => ledKinds(u).includes(kind);

/** Teams this person is on, and so all they may see: both for an admin, otherwise the ones an admin picked. Leading a team counts as being on it. */
export const teamsOf = (u: Ranked): Kind[] => KINDS.filter((k) => canLead(u, k) || u.teams.includes(k));
export const onTeam = (u: Ranked, kind: Kind): boolean => teamsOf(u).includes(kind);

export function assertLead(u: Ranked, kind: Kind): void {
  if (!canLead(u, kind)) throw new HttpError(403, `Only ${TEAM[kind].name} admins can do this`);
}
export function assertAnyLead(u: Ranked): void {
  if (!ledKinds(u).length) throw new HttpError(403, 'Only admins can do this');
}
export function assertTeam(u: Ranked, kind: Kind): void {
  if (!onTeam(u, kind)) throw new HttpError(403, `You're not on the ${TEAM[kind].name} team. An admin can add you`);
}
export function assertAnyTeam(u: Ranked): void {
  if (!teamsOf(u).length) throw new HttpError(403, "You're not on a team yet. An admin can add you to one");
}

/** The same rule as onTeam, for looking people up: active people who can work with this team's contacts. */
export const peopleOn = (kind: Kind) =>
  ({ disabled: false, OR: [{ role: 'ADMIN' }, { teams: { has: kind } }, { leads: { has: kind } }] }) satisfies Prisma.UserWhereInput;

/** Contacts someone may see and act on: everyone's in the teams they lead, their own in the other teams they are on. */
export const visibleTo = (u: Ranked & { id: string }): Prisma.ContactWhereInput =>
  u.role === 'ADMIN' ? {} : { OR: [{ assignedToId: u.id, kind: { in: teamsOf(u) } }, { kind: { in: ledKinds(u) } }] };

/**
 * Contacts someone may open to read the emails and chat: the ones above, plus any on their teams they were tagged on.
 * Admins are handled apart, because Prisma drops an empty filter inside OR instead of letting everything through.
 */
export const openTo = (u: Ranked & { id: string }): Prisma.ContactWhereInput =>
  u.role === 'ADMIN' ? {} : { OR: [visibleTo(u), { kind: { in: teamsOf(u) }, notices: { some: { userId: u.id, tagged: true } } }] };

/**
 * How far this person's say goes over someone else on the Team page. A lead runs the organizers on their own team, and
 * can only take someone who is on both teams off theirs. Other leads and super admins are out of their reach.
 */
export function sayOver(u: Ranked & { id: string }, them: Ranked & { id: string }): 'manage' | 'remove' | null {
  if (u.role === 'ADMIN') return 'manage';
  if (u.id === them.id || them.role === 'ADMIN' || them.leads.length || !them.teams.some((k) => u.leads.includes(k))) return null;
  return them.teams.every((k) => u.leads.includes(k)) ? 'manage' : 'remove';
}

/** What to store when an admin changes someone's teams. Leads always stay a subset: leaving a team drops its lead, and being made lead adds the team. */
export function settleTeams(now: Pick<Ranked, 'teams' | 'leads'>, change: Partial<Pick<Ranked, 'teams' | 'leads'>>): Pick<Ranked, 'teams' | 'leads'> {
  const leads = change.leads ?? now.leads;
  const teams = change.teams ?? [...now.teams, ...leads];
  return { teams: KINDS.filter((k) => teams.includes(k)), leads: KINDS.filter((k) => leads.includes(k) && teams.includes(k)) };
}
