import { AUTO_KINDS, KINDS, TEAM, type Kind } from './kind';

/** What someone may see and do, as stored. */
export interface Access {
  role: 'ADMIN' | 'ORGANIZER';
  teams: Kind[];
  leads: Kind[];
}
export interface AccessOption extends Access {
  value: string;
  label: string;
}

const option = (value: string, label: string, teams: readonly Kind[], leads: readonly Kind[] = [], role: Access['role'] = 'ORGANIZER'): AccessOption => ({ value, label, role, teams: [...teams], leads: [...leads] });

/**
 * The one dropdown on the Team page. A lead runs a team (`leads`); a super admin is the ADMIN role.
 */
export const ACCESS: readonly AccessOption[] = [
  ...KINDS.map((k) => option(k, `${TEAM[k].name} organizer`, [k])),
  option('BOTH', 'Marketing and Industry organizer', AUTO_KINDS),
  ...KINDS.map((k) => option(`${k}_LEAD`, `${TEAM[k].name} lead`, [k], [k])),
  option('BOTH_LEAD', 'Marketing and Industry lead', AUTO_KINDS, AUTO_KINDS),
  option('ADMIN', 'Super admin', [], [], 'ADMIN'),
];

const same = (a: readonly Kind[], b: readonly Kind[]) => KINDS.every((k) => a.includes(k) === b.includes(k));

/** Which choice someone has now. Leading one team while helping on another isn't on the list, so it gets its own. Null when they are on no team. */
export function accessOf(a: Access): AccessOption | null {
  if (a.role === 'ADMIN') return ACCESS.find((o) => o.role === 'ADMIN')!;
  const teams = KINDS.filter((k) => a.teams.includes(k) || a.leads.includes(k));
  if (!teams.length) return null;
  const listed = ACCESS.find((o) => o.role === a.role && same(o.teams, teams) && same(o.leads, a.leads));
  const names = (led: boolean) => teams.filter((k) => a.leads.includes(k) === led).map((k) => TEAM[k].name).join(' and ');
  const label = !names(true) ? `${names(false)} organizer` : names(false) ? `${names(true)} lead, also ${names(false)}` : `${names(true)} lead`;
  return listed ?? option('MIXED', label, teams, a.leads);
}
