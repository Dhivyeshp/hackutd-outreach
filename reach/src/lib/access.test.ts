import { describe, expect, it } from 'vitest';
import { ACCESS, accessOf } from './access';

describe('the access dropdown', () => {
  it('offers these, and reads each one back', () => {
    expect(ACCESS.map((o) => o.label)).toEqual(['Marketing organizer', 'Industry organizer', 'Organizer on both', 'Marketing admin', 'Industry admin', 'Admin of both', 'Super admin']);
    for (const o of ACCESS) expect(accessOf(o)).toEqual(o);
  });
  it('only ever makes someone lead a team they are on', () => {
    for (const o of ACCESS) expect(o.leads.every((k) => o.teams.includes(k))).toBe(true);
  });
  it('shows a mix as it is', () => expect(accessOf({ role: 'ORGANIZER', teams: ['FACULTY', 'SPONSOR'], leads: ['SPONSOR'] })).toMatchObject({ label: 'Industry admin, also Marketing', teams: ['FACULTY', 'SPONSOR'], leads: ['SPONSOR'] }));
  it('has nothing for someone on no team', () => expect(accessOf({ role: 'ORGANIZER', teams: [], leads: [] })).toBeNull());
  it('is Super admin whatever else is stored', () => expect(accessOf({ role: 'ADMIN', teams: ['FACULTY'], leads: [] })?.value).toBe('ADMIN'));
});
