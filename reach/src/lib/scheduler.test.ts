import { describe, expect, it } from 'vitest';
import { batchSize, gapMs, inSendWindow, planGaps, jobDue, shareOut } from './scheduler';

describe('inSendWindow', () => {
  it('is 8am-7pm in the organizer timezone', () => {
    // 15:00Z = 9am CST(-6)? In March 10 2026 Dallas is CDT(-5) => 10:00
    expect(inSendWindow(new Date('2026-03-10T15:00:00Z'), 'America/Chicago')).toBe(true);
    expect(inSendWindow(new Date('2026-03-10T12:59:00Z'), 'America/Chicago')).toBe(false); // 7:59
    expect(inSendWindow(new Date('2026-03-10T13:00:00Z'), 'America/Chicago')).toBe(true); // 8:00
    expect(inSendWindow(new Date('2026-03-10T23:59:00Z'), 'America/Chicago')).toBe(true); // 18:59
    expect(inSendWindow(new Date('2026-03-11T00:00:00Z'), 'America/Chicago')).toBe(false); // 19:00
  });
  it('falls back to Chicago on a bad timezone', () => {
    expect(inSendWindow(new Date('2026-03-10T15:00:00Z'), 'Not/AZone')).toBe(true);
  });
});

describe('gapMs', () => {
  it('is within 8-16s', () => {
    expect(gapMs(() => 0)).toBe(8_000);
    expect(gapMs(() => 0.999999)).toBeLessThanOrEqual(16_000);
    for (let i = 0; i < 100; i++) {
      const g = gapMs();
      expect(g).toBeGreaterThanOrEqual(8_000);
      expect(g).toBeLessThanOrEqual(16_000);
    }
  });
});

describe('batchSize', () => {
  const base = { cap: 50, remainingDaily: 50, sentLastHour: 0, perMinuteRemaining: 30, queued: 500 };
  it('spreads 50 a day over the day, two at a time', () => {
    expect(batchSize(base)).toBe(2);
  });
  it('gets through a whole day of 50 before the sending day ends', () => {
    const sent: number[] = [];
    for (let min = 0; min < 11 * 60; min += 15) {
      const n = batchSize({ ...base, remainingDaily: 50 - sent.length, sentLastHour: sent.filter((m) => min - m < 60).length });
      sent.push(...Array<number>(n).fill(min));
    }
    expect(sent).toHaveLength(50);
    expect(sent.at(-1)!).toBeGreaterThan(6 * 60);
  });
  it('still sends with a tiny cap', () => {
    expect(batchSize({ ...base, cap: 1, remainingDaily: 1 })).toBe(1);
  });
  it('stops when the hourly budget is used', () => {
    expect(batchSize({ ...base, sentLastHour: 7 })).toBe(0);
    expect(batchSize({ ...base, sentLastHour: 6 })).toBe(1);
  });
  it('respects queue, daily remaining, per-minute', () => {
    expect(batchSize({ ...base, queued: 2 })).toBe(2);
    expect(batchSize({ ...base, remainingDaily: 1 })).toBe(1);
    expect(batchSize({ ...base, perMinuteRemaining: 0 })).toBe(0);
  });
  it('is zero for zero cap', () => {
    expect(batchSize({ ...base, cap: 0 })).toBe(0);
  });
});

describe('shareOut', () => {
  const people = (n: number, sent = 0) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, want: 2, sent }));
  const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
  /** A whole sending day, one run every 15 minutes. */
  const day = (n: number, cap = 100) => {
    const log = new Map(people(n).map((p) => [p.id, [] as number[]]));
    for (let min = 0; min < 11 * 60; min += 15) {
      const wishes = [...log].map(([id, sent]) => ({ id, sent: sent.length, want: batchSize({ cap: 50, remainingDaily: 50 - sent.length, sentLastHour: sent.filter((m) => min - m < 60).length, perMinuteRemaining: 30, queued: 500 }) }));
      for (const [id, k] of shareOut(wishes, { cap, sent: [...log.values()].flat().length })) log.get(id)!.push(...Array<number>(k).fill(min));
    }
    return [...log.values()].map((s) => s.length);
  };
  it('sends 100 a day between them, however many there are', () => {
    expect(day(1)).toEqual([50]);
    expect(day(2)).toEqual([50, 50]);
    expect(day(5)).toEqual([20, 20, 20, 20, 20]);
    for (const n of [3, 7, 10, 14, 30]) {
      const sent = day(n);
      expect(sent.reduce((a, b) => a + b, 0)).toBe(100);
      expect(Math.max(...sent) - Math.min(...sent)).toBeLessThanOrEqual(1);
    }
  });
  it('never goes over what is left', () => {
    expect(total(shareOut(people(5), { cap: 100, sent: 99 }))).toBe(1);
    expect(total(shareOut(people(5), { cap: 100, sent: 100 }))).toBe(0);
    expect(total(shareOut(people(5), { cap: 100, sent: 300 }))).toBe(0);
    expect(total(shareOut(people(5), { cap: 0, sent: 0 }))).toBe(0);
  });
  it('starts with whoever has sent least, and gives nobody more than they can send', () => {
    const got = shareOut([{ id: 'busy', want: 2, sent: 30 }, { id: 'new', want: 2, sent: 0 }, { id: 'last one', want: 1, sent: 3 }], { cap: 100, sent: 33 });
    expect([...got]).toEqual([['busy', 1], ['new', 2], ['last one', 1]]);
  });
});

describe('planGaps', () => {
  it('stops adding sends once the time budget is exhausted', () => {
    const gaps = planGaps(20, 100_000, () => 0);
    expect(gaps.length).toBeLessThan(20);
    expect(gaps.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(100_000);
  });
});

describe('jobDue', () => {
  const calls = (job: 'send' | 'track', every: number) => {
    const from = new Date('2026-12-28T06:00:00Z').getTime();
    return Array.from({ length: (24 * 60) / every }, (_, i) => new Date(from + i * every * 60_000 + 2_000)).filter((t) => jobDue(job, t));
  };
  it('takes every call of a scheduler that is set up right', () => {
    expect(calls('send', 15)).toHaveLength(44);
    expect(calls('track', 30)).toHaveLength(22);
  });
  it('leaves the database asleep between quarters and at night when it calls every 2 minutes', () => {
    const minutes = new Set(calls('send', 2).map((t) => t.getUTCMinutes() % 15));
    expect(Math.max(...minutes)).toBeLessThan(3);
    expect(jobDue('send', new Date('2026-12-28T09:00:00Z'))).toBe(false); // 3am
    expect(jobDue('send', new Date('2026-12-29T00:45:00Z'))).toBe(true); // 6:45pm
    expect(jobDue('send', new Date('2026-12-29T01:00:00Z'))).toBe(false); // 7pm
  });
});
