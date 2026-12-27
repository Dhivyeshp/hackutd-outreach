import { describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({ prisma: {} }));
import { badTime, nextMorning, quickTimes, snoozeTimes } from './ready';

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
describe('quickTimes', () => {
  const labels = (s: string) => quickTimes(at(s), TZ).map((q) => `${q.label} ${q.at.toISOString().slice(5, 13)}`);
  it('names the next morning, afternoon and Monday', () => {
    expect(labels('2026-12-29T16:00:00Z')).toEqual(['This afternoon 12-29T19', 'Tomorrow morning 12-30T14', 'Monday morning 01-04T14']);
    expect(labels('2026-12-29T22:00:00Z')).toEqual(['Tomorrow morning 12-30T14', 'Tomorrow afternoon 12-30T19', 'Monday morning 01-04T14']);
    expect(labels('2026-12-29T07:00:00Z')).toEqual(['This morning 12-29T14', 'This afternoon 12-29T19', 'Monday morning 01-04T14']);
    expect(labels('2026-12-28T03:00:00Z')).toEqual(['Tomorrow morning 12-28T14', 'Tomorrow afternoon 12-28T19']);
  });
});
describe('snoozeTimes', () => {
  const labels = (s: string) => snoozeTimes(at(s)).map((q) => q.label);
  it('adds later today while there is some of it left', () => {
    expect(labels('2026-12-29T16:00:00Z')).toEqual(['This afternoon', 'Later today', 'Tomorrow morning', 'Monday morning']);
    expect(labels('2026-12-29T23:30:00Z')).toEqual(['Tomorrow morning', 'Tomorrow afternoon', 'Monday morning']);
    expect(labels('2026-12-29T07:00:00Z')).toEqual(['This morning', 'This afternoon', 'Later today', 'Monday morning']);
  });
  it('only ever offers times that can be kept', () => {
    for (let h = 0; h < 24 * 7; h += 5) {
      const now = new Date(Date.parse('2027-03-10T00:20:00Z') + h * 3_600_000);
      for (const q of snoozeTimes(now)) expect(badTime(q.at, now, TZ), `${q.label} from ${now.toISOString()}`).toBeNull();
    }
  });
});
describe('badTime', () => {
  const now = at('2026-12-28T18:00:00Z');
  it('takes the day, not the night, the past or next year', () => {
    expect(badTime(at('2026-12-29T14:00:00Z'), now, TZ)).toBeNull();
    expect(badTime(at('2026-12-29T06:00:00Z'), now, TZ)).toMatch(/8am and 6:45pm/);
    expect(badTime(at('2026-12-29T01:00:00Z'), now, TZ)).toMatch(/8am and 6:45pm/);
    expect(badTime(at('2026-12-30T00:45:00Z'), now, TZ)).toBeNull();
    expect(badTime(at('2026-12-30T00:50:00Z'), now, TZ)).toMatch(/8am and 6:45pm/);
    expect(badTime(at('2026-12-28T17:00:00Z'), now, TZ)).toMatch(/passed/);
    expect(badTime(at('2027-12-29T14:00:00Z'), now, TZ)).toMatch(/60 days/);
  });
});
