import { describe, expect, it } from 'vitest';
import { mayWriteFirst, needsApproval, sortDecision } from './approval';

describe('needsApproval', () => {
  const on = { needsApproval: true };
  const poc = { role: 'ORGANIZER', leads: [], teams: ['SPONSOR' as const] };
  const industryLead = { role: 'ORGANIZER', leads: ['SPONSOR' as const], teams: ['SPONSOR' as const] };
  it('holds POCs but not admins, and only while the rule is on', () => {
    expect(needsApproval(on, poc, 'SPONSOR')).toBe(true);
    expect(needsApproval(on, { role: 'ADMIN', leads: [], teams: [] }, 'SPONSOR')).toBe(false);
    expect(needsApproval({ needsApproval: false }, poc, 'SPONSOR')).toBe(false);
  });
  it('lets a lead skip it only on their own team', () => {
    expect(needsApproval(on, industryLead, 'SPONSOR')).toBe(false);
    expect(needsApproval(on, industryLead, 'FACULTY')).toBe(true);
  });
});

describe('sortDecision', () => {
  it('never approves an email the lead did not see', () => {
    expect(sortDecision(['a', 'b', 'late'], ['a'], ['b'])).toEqual({ send: ['a'], back: ['b'], unseen: ['late'] });
  });
  it('ignores ids that are not waiting in this request', () => {
    expect(sortDecision(['a'], ['a', 'other'], [])).toEqual({ send: ['a'], back: [], unseen: [] });
  });
  it('lets leaving out win over approving', () => {
    expect(sortDecision(['a'], ['a'], ['a'])).toEqual({ send: [], back: ['a'], unseen: [] });
  });
});

describe('mayWriteFirst', () => {
  const rule = { needsApproval: true };
  const on = (kind: 'SPONSOR' | 'LOGISTICS') => ({ id: 'p', role: 'ORGANIZER', teams: [kind], leads: [] });
  it('lets Logistics write once a lead said yes, and not before', () => {
    const ask = (approval: string | null) => mayWriteFirst(rule, on('LOGISTICS'), { kind: 'LOGISTICS', batch: approval ? { approval } : null });
    expect([ask(null), ask('WAITING'), ask('REJECTED'), ask('APPROVED')]).toEqual([false, false, false, true]);
  });
  it("keeps the approved text for the teams that send from a template", () => expect(mayWriteFirst(rule, on('SPONSOR'), { kind: 'SPONSOR', batch: { approval: 'APPROVED' } })).toBe(false));
  it('never stops a lead', () => expect(mayWriteFirst(rule, { ...on('LOGISTICS'), leads: ['LOGISTICS'] }, { kind: 'LOGISTICS', batch: null })).toBe(true));
});
