import { describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({ prisma: {} }));
import { badTime, nextMorning } from './ready';

const TZ = 'America/Chicago';
const at = (s: string) => new Date(s);
describe('nextMorning', () => {
  it('is today when it is approved after midnight, tomorrow during the day', () => {
    expect(nextMorning(at('2026-12-28T06:10:00Z'), TZ)).toEqual(at('2026-12-28T14:00:00Z'));
    expect(nextMorning(at('2026-12-28T18:00:00Z'), TZ)).toEqual(at('2026-12-29T14:00:00Z'));
    expect(nextMorning(at('2026-12-28T14:00:00Z'), TZ)).toEqual(at('2026-12-29T14:00:00Z'));
  });
  it('stays at 8 when the clocks change', () => {
    expect(nextMorning(at('2027-03-14T03:00:00Z'), TZ)).toEqual(at('2027-03-14T13:00:00Z'));
  });
});
describe('badTime', () => {
  const now = at('2026-12-28T18:00:00Z');
  it('takes the day, not the night, the past or next year', () => {
    expect(badTime(at('2026-12-29T14:00:00Z'), now, TZ)).toBeNull();
    expect(badTime(at('2026-12-29T06:00:00Z'), now, TZ)).toMatch(/8am and 7pm/);
    expect(badTime(at('2026-12-29T01:00:00Z'), now, TZ)).toMatch(/8am and 7pm/);
    expect(badTime(at('2026-12-28T17:00:00Z'), now, TZ)).toMatch(/passed/);
    expect(badTime(at('2027-12-29T14:00:00Z'), now, TZ)).toMatch(/60 days/);
  });
});
