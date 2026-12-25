import { describe, expect, it } from 'vitest';
import { followUpDue } from './follow-up';

const sent = new Date('2026-12-01T12:00:00Z');
const base = { status: 'SENT', stage: 'REACHED_OUT', sentAt: sent, followedUpAt: null, followUps: 0, gmailThreadId: 't' };

describe('followUpDue', () => {
  it('is five days after the last email', () => {
    expect(followUpDue(base)?.toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(followUpDue({ ...base, followUps: 1, followedUpAt: new Date('2026-12-07T12:00:00Z') })?.toISOString()).toBe('2026-12-12T12:00:00.000Z');
  });
  it.each([
    ['they replied', { status: 'REPLIED' }],
    ['it bounced', { status: 'BOUNCED' }],
    ['they opted out', { status: 'OPTED_OUT' }],
    ['they said no', { stage: 'REJECTED' }],
    ['two went out already', { followUps: 2 }],
    ['SPARK never emailed them', { gmailThreadId: null }],
  ])('is never when %s', (_, change) => expect(followUpDue({ ...base, ...change })).toBeNull());
});
