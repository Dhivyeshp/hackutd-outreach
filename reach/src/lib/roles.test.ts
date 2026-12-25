import { describe, expect, it } from 'vitest';
import { assertAnyLead, assertLead, canLead, teamsFor, openTo, visibleTo } from './roles';

const admin = { id: 'a', role: 'ADMIN', leads: [] };
const industry = { id: 'i', role: 'ORGANIZER', leads: ['SPONSOR' as const] };
const poc = { id: 'p', role: 'ORGANIZER', leads: [] };

describe('team leads', () => {
  it('run their own team only, admins run both, POCs none', () => {
    expect([canLead(industry, 'SPONSOR'), canLead(industry, 'FACULTY')]).toEqual([true, false]);
    expect([canLead(admin, 'SPONSOR'), canLead(admin, 'FACULTY')]).toEqual([true, true]);
    expect(() => assertLead(industry, 'FACULTY')).toThrow(/Marketing/);
    expect(() => assertAnyLead(poc)).toThrow();
    expect(() => assertAnyLead(industry)).not.toThrow();
  });
  it('see their team plus their own contacts', () => {
    expect(visibleTo(admin)).toEqual({});
    expect(visibleTo(industry)).toEqual({ OR: [{ assignedToId: 'i' }, { kind: { in: ['SPONSOR'] } }] });
    expect(visibleTo(poc)).toEqual({ OR: [{ assignedToId: 'p' }, { kind: { in: [] } }] });
  });
  it('get tabs for the teams they work with', () => {
    expect(teamsFor(industry, [])).toEqual(['SPONSOR']);
    expect(teamsFor(industry, ['FACULTY'])).toEqual(['FACULTY', 'SPONSOR']);
    expect(teamsFor(poc, ['SPONSOR'])).toEqual(['SPONSOR']);
    expect(teamsFor(poc, [])).toEqual(['FACULTY', 'SPONSOR']);
  });
});

describe('openTo', () => {
  it('never restricts an admin, and adds tagged contacts for everyone else', () => {
    expect(openTo({ id: 'a', role: 'ADMIN', leads: [] })).toEqual({});
    expect(openTo({ id: 'p', role: 'ORGANIZER', leads: [] }).OR).toContainEqual({ notices: { some: { userId: 'p', tagged: true } } });
  });
});
