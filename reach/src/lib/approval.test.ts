import { describe, expect, it } from 'vitest';
import { needsApproval, sortDecision } from './approval';

describe('needsApproval', () => {
  it('holds POCs but not admins, and only while the rule is on', () => {
    expect(needsApproval({ needsApproval: true }, { role: 'ORGANIZER' })).toBe(true);
    expect(needsApproval({ needsApproval: true }, { role: 'ADMIN' })).toBe(false);
    expect(needsApproval({ needsApproval: false }, { role: 'ORGANIZER' })).toBe(false);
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
