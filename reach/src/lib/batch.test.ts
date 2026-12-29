import { describe, expect, it } from 'vitest';
import { pickEvenly, planBatch, splitVariants, type Candidate } from './batch';

const c = (id: string, over: Partial<Candidate> = {}): Candidate => ({ id, email: `${id}@example.com`, status: 'PENDING', stage: 'NEW', verification: 'VALID', assignedToId: 'sam', ...over });
const opts = { includeContacted: false, allowNonValid: false, blockedSenders: new Set<string>() };

describe('planBatch', () => {
  it('leaves out anyone without an address', () => expect(planBatch([c('call', { email: null })], opts)).toMatchObject({ send: [], skipped: { no_email: 1 } }));
  const list = [
    c('ok'),
    c('asked', { status: 'IN_REVIEW' }),
    c('sent', { status: 'SENT' }),
    c('ghosted', { stage: 'GHOSTED' }),
    c('confirmed', { stage: 'CONFIRMED' }),
    c('risky', { verification: 'RISKY' }),
    c('nobody', { assignedToId: null }),
    c('nogmail', { assignedToId: 'kim' }),
  ];
  it('sends only to the safe ones and explains the rest', () => {
    const r = planBatch(list, { ...opts, blockedSenders: new Set(['kim']) });
    expect(r.send).toEqual(['ok']);
    expect(r.skipped).toEqual({ in_review: 1, already_sent: 1, already_contacted: 1, in_conversation: 1, not_verified: 1, no_owner: 1, sender_blocked: 1 });
  });
  it('can include earlier contacts, but never confirmed or rejected ones', () => {
    const r = planBatch([...list, c('no', { stage: 'REJECTED' })], { ...opts, includeContacted: true });
    expect(r.send).toContain('ghosted');
    expect(r.send).not.toContain('confirmed');
    expect(r.send).not.toContain('no');
  });
});

describe('splitVariants', () => {
  it('splits 50 people 25/25 and keeps each sender balanced', () => {
    const people = Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, assignedToId: `s${i % 5}` }));
    for (let run = 0; run < 50; run++) {
      const v = splitVariants(people, 50);
      expect([...v.values()].filter((x) => x === 'B')).toHaveLength(25);
      for (let s = 0; s < 5; s++) expect(people.filter((p) => p.assignedToId === `s${s}` && v.get(p.id) === 'B')).toHaveLength(5);
    }
  });
  it('respects an uneven share', () => {
    const v = splitVariants(Array.from({ length: 100 }, (_, i) => ({ id: `c${i}`, assignedToId: 's' })), 20);
    expect([...v.values()].filter((x) => x === 'B')).toHaveLength(20);
  });
});

describe('pickEvenly', () => {
  it('takes turns across POCs and falls through when one runs out', () => {
    const list = [...'aaaaaa'].map(() => ({ assignedToId: 'a' })).concat({ assignedToId: 'b' });
    expect(pickEvenly(list, 4).filter((x) => x.assignedToId === 'b')).toHaveLength(1);
    expect(pickEvenly(list, 50)).toHaveLength(7);
    expect(pickEvenly([], 5)).toEqual([]);
  });
});
