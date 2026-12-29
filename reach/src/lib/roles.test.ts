import { describe, expect, it } from 'vitest';
import { assertAnyLead, assertAnyTeam, assertLead, assertTeam, canLead, openTo, settleTeams, teamsOf, visibleTo } from './roles';
import type { Kind } from './kind';

const person = (id: string, teams: Kind[], leads: Kind[] = [], role = 'ORGANIZER') => ({ id, role, teams, leads });
const admin = person('a', [], [], 'ADMIN');
const industry = person('i', ['SPONSOR'], ['SPONSOR']);
const poc = person('p', ['FACULTY']);
const nobody = person('n', []);

describe('teams', () => {
  it('are all for an admin, the picked ones for everyone else, and none until picked', () => {
    expect(teamsOf(admin)).toEqual(['FACULTY', 'SPONSOR', 'LOGISTICS']);
    expect(teamsOf(poc)).toEqual(['FACULTY']);
    expect(teamsOf(nobody)).toEqual([]);
  });
  it('include a team someone leads, even if it is not listed', () => expect(teamsOf(person('x', ['FACULTY'], ['SPONSOR']))).toEqual(['FACULTY', 'SPONSOR']));
  it('refuse everyone else', () => {
    expect(() => assertTeam(poc, 'SPONSOR')).toThrow(/Industry/);
    expect(() => assertTeam(poc, 'FACULTY')).not.toThrow();
    expect(() => assertTeam(nobody, 'FACULTY')).toThrow();
    expect(() => assertAnyTeam(nobody)).toThrow();
    for (const k of ['FACULTY', 'SPONSOR', 'LOGISTICS'] as const) expect(() => assertTeam(admin, k)).not.toThrow();
  });
});

describe('team leads', () => {
  it('run their own team only, admins run both, POCs none', () => {
    expect([canLead(industry, 'SPONSOR'), canLead(industry, 'FACULTY')]).toEqual([true, false]);
    expect([canLead(admin, 'SPONSOR'), canLead(admin, 'FACULTY')]).toEqual([true, true]);
    expect(() => assertLead(industry, 'FACULTY')).toThrow(/Marketing/);
    expect(() => assertAnyLead(poc)).toThrow();
    expect(() => assertAnyLead(industry)).not.toThrow();
  });
  it('see their whole team, and only their own contacts on another team they are on', () => {
    expect(visibleTo(admin)).toEqual({});
    expect(visibleTo(industry)).toEqual({ OR: [{ assignedToId: 'i', kind: { in: ['SPONSOR'] } }, { kind: { in: ['SPONSOR'] } }] });
    expect(visibleTo(person('m', ['FACULTY', 'SPONSOR'], ['SPONSOR']))).toEqual({ OR: [{ assignedToId: 'm', kind: { in: ['FACULTY', 'SPONSOR'] } }, { kind: { in: ['SPONSOR'] } }] });
  });
});

describe('POCs', () => {
  it('see their own contacts within their teams, and nothing without one', () => {
    expect(visibleTo(poc)).toEqual({ OR: [{ assignedToId: 'p', kind: { in: ['FACULTY'] } }, { kind: { in: [] } }] });
    expect(visibleTo(nobody)).toEqual({ OR: [{ assignedToId: 'n', kind: { in: [] } }, { kind: { in: [] } }] });
  });
});

describe('openTo', () => {
  it('never restricts an admin, and adds tagged contacts on their own teams for everyone else', () => {
    expect(openTo(admin)).toEqual({});
    expect(openTo(poc).OR).toEqual([visibleTo(poc), { kind: { in: ['FACULTY'] }, notices: { some: { userId: 'p', tagged: true } } }]);
  });
});

describe('settleTeams', () => {
  const both: Kind[] = ['FACULTY', 'SPONSOR'];
  it('drops the lead of a team someone leaves', () => {
    expect(settleTeams({ teams: both, leads: both }, { teams: ['FACULTY'] })).toEqual({ teams: ['FACULTY'], leads: ['FACULTY'] });
    expect(settleTeams({ teams: [], leads: [] }, { teams: ['FACULTY'], leads: ['SPONSOR'] })).toEqual({ teams: ['FACULTY'], leads: [] });
  });
  it('puts a new lead on the team', () => expect(settleTeams({ teams: ['FACULTY'], leads: [] }, { leads: ['SPONSOR'] })).toEqual({ teams: both, leads: ['SPONSOR'] }));
  it('keeps someone who leads one team and helps on the other', () => expect(settleTeams({ teams: both, leads: ['SPONSOR'] }, {})).toEqual({ teams: both, leads: ['SPONSOR'] }));
});
