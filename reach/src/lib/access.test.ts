import { describe, expect, it } from 'vitest';
import { ACCESS, accessOf } from './access';
import type { Kind } from './kind';

describe('the access dropdown', () => {
  it('offers these, and reads each one back', () => {
    expect(ACCESS.map((o) => o.label)).toEqual(['Marketing organizer', 'Industry organizer', 'Logistics organizer', 'Marketing and Industry organizer', 'Marketing lead', 'Industry lead', 'Logistics lead', 'Marketing and Industry lead', 'Super admin']);
    for (const o of ACCESS) expect(accessOf(o)).toEqual(o);
  });
  it('only ever makes someone lead a team they are on', () => {
    for (const o of ACCESS) expect(o.leads.every((k) => o.teams.includes(k))).toBe(true);
  });
  it('shows a mix as it is', () => expect(accessOf({ role: 'ORGANIZER', teams: ['FACULTY', 'SPONSOR'], leads: ['SPONSOR'] })).toMatchObject({ label: 'Industry lead, also Marketing', teams: ['FACULTY', 'SPONSOR'], leads: ['SPONSOR'] }));
  it('names any other mix of the three teams', () => {
    const label = (teams: Kind[], leads: Kind[] = []) => accessOf({ role: 'ORGANIZER', teams, leads })!.label;
    expect(label(['SPONSOR', 'LOGISTICS'])).toBe('Industry and Logistics organizer');
    expect(label(['SPONSOR', 'LOGISTICS'], ['SPONSOR', 'LOGISTICS'])).toBe('Industry and Logistics lead');
    expect(label(['SPONSOR', 'LOGISTICS'], ['LOGISTICS'])).toBe('Logistics lead, also Industry');
  });
  it('has nothing for someone on no team', () => expect(accessOf({ role: 'ORGANIZER', teams: [], leads: [] })).toBeNull());
  it('is Super admin whatever else is stored', () => expect(accessOf({ role: 'ADMIN', teams: ['FACULTY'], leads: [] })?.value).toBe('ADMIN'));
});
