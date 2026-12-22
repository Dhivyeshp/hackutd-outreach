import { describe, expect, it } from 'vitest';
import { abReport, fisherExact, neededPerVersion, wilson, type TestRow } from './ab-stats';

const sentAt = new Date('2026-03-01T15:00:00Z');
const now = new Date('2026-03-20T15:00:00Z');
const row = (variant: 'A' | 'B', status: string, extra: Partial<TestRow> = {}): TestRow => ({ variant, status, stage: 'REACHED_OUT', sentAt, repliedAt: null, sender: 'Sam', ...extra });
const many = (n: number, r: TestRow) => Array.from({ length: n }, () => r);
const arm = (v: 'A' | 'B', sent: number, replied: number) => [...many(replied, row(v, 'REPLIED')), ...many(sent - replied, row(v, 'SENT'))];

describe('statistics', () => {
  it('matches known Fisher exact values', () => {
    expect(fisherExact(1, 10, 11, 14)).toBeCloseTo(0.002759, 5); // textbook 2x2
    expect(fisherExact(3, 4, 1, 4)).toBeCloseTo(0.485714, 5); // lady tasting tea
    expect(fisherExact(0, 0, 1, 5)).toBe(1);
  });
  it('matches a known Wilson interval and stays sane at zero', () => {
    const [lo, hi] = wilson(10, 100);
    expect(lo).toBeCloseTo(0.0552, 3);
    expect(hi).toBeCloseTo(0.1744, 3);
    expect(wilson(0, 25)[0]).toBe(0);
    expect(wilson(0, 25)[1]).toBeGreaterThan(0.1);
  });
  it('sizes a 10% vs 20% test at about 200 each', () => {
    expect(neededPerVersion(0.1, 0.2)).toBeGreaterThan(180);
    expect(neededPerVersion(0.1, 0.2)).toBeLessThan(210);
    expect(neededPerVersion(0.1, 0.1)).toBeNull();
  });
});

describe('abReport', () => {
  it('holds back a verdict on tiny samples', () => {
    expect(abReport([...arm('A', 10, 0), ...arm('B', 10, 8)], now).verdict).toBe('too_early');
  });
  it('can call a big gap on a 50-person send but not a small one', () => {
    expect(abReport([...arm('A', 25, 2), ...arm('B', 25, 12)], now).verdict).toBe('B');
    expect(abReport([...arm('A', 25, 3), ...arm('B', 25, 5)], now).verdict).toBe('tie');
  });
  it('measures replies over delivered mail, so bounces do not drag a version down', () => {
    const r = abReport([...arm('A', 20, 5), ...many(20, row('A', 'BOUNCED'))], now);
    expect(r.A).toMatchObject({ sent: 40, delivered: 20, bounceRate: 0.5, replyRate: 0.25 });
  });
  it('counts interest only from people who replied, and reports median reply time', () => {
    const at = (h: number) => new Date(sentAt.getTime() + h * 3_600_000);
    const r = abReport([row('A', 'REPLIED', { stage: 'INTERESTED', repliedAt: at(2) }), row('A', 'REPLIED', { repliedAt: at(10) }), row('A', 'SENT', { stage: 'CONFIRMED' })], now);
    expect(r.A.interested).toBe(1);
    expect(r.A.medianReplyHours).toBe(6);
  });
  it('counts recent unanswered mail as still waiting', () => {
    expect(abReport([row('A', 'SENT', { sentAt: new Date(now.getTime() - 3_600_000) }), row('A', 'SENT')], now).stillWaiting).toBe(1);
  });
  it('splits results by sender', () => {
    const r = abReport([row('A', 'REPLIED'), row('B', 'SENT', { sender: 'Ana' })], now);
    expect(r.bySender).toEqual([
      { sender: 'Ana', A: { delivered: 0, replied: 0 }, B: { delivered: 1, replied: 0 } },
      { sender: 'Sam', A: { delivered: 1, replied: 1 }, B: { delivered: 0, replied: 0 } },
    ]);
  });
});
