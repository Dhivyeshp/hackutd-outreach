import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askDatabase, openWatch, remember, sealWatch, type Watch } from './watch';

const at = (local: string) => new Date(`2026-12-28T${local}-06:00`);
const ask = (asked: string, now: string, news = 0) => askDatabase(at(asked).getTime(), news, at(now));

describe('askDatabase', () => {
  it('goes along with the send job by day', () => {
    expect(ask('10:00:30', '10:14:59')).toBe(false);
    expect(ask('10:00:30', '10:15:00')).toBe(true);
  });
  it('leaves it asleep in the evening and at night', () => {
    expect(ask('18:45:10', '19:00:00')).toBe(false);
    expect(ask('00:10:00', '07:59:59')).toBe(false);
    expect(ask('00:10:00', '08:00:00')).toBe(true);
  });
  it('asks when there is news, at any hour, but not twice for the same', () => {
    expect(ask('19:30:00', '22:00:05', at('22:00:00').getTime())).toBe(true);
    expect(ask('22:00:05', '22:01:30', at('22:00:00').getTime())).toBe(false);
  });
  it("isn't kept awake by a computer whose clock is ahead", () => {
    expect(ask('22:00:05', '22:01:30', at('23:30:00').getTime())).toBe(false);
  });
  it('asks once a day whatever happens', () => {
    expect(askDatabase(at('21:00:00').getTime() - 86_400_000, 0, at('21:00:01'))).toBe(true);
  });
});

describe('the sealed pass', () => {
  beforeEach(() => vi.stubEnv('ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64')));
  afterEach(() => vi.unstubAllEnvs());
  const w: Watch = { user: 'u1', email: 'kim@acmutd.co', gmail: 'x'.repeat(200), seen: '123', asked: 5, told: [] };
  it('opens only for whoever it was made for', () => {
    const sealed = sealWatch(w);
    expect(openWatch(sealed, 'kim@acmutd.co')).toEqual(w);
    expect(openWatch(sealed, 'sam@acmutd.co')).toBeNull();
    expect(openWatch(`${sealed.slice(0, -6)}AAAAA=`, 'kim@acmutd.co')).toBeNull();
    expect(openWatch(undefined, 'kim@acmutd.co')).toBeNull();
    expect(sealed).not.toContain('kim');
  });
  it('still fits in a cookie when full', () => {
    const told = remember([], Array.from({ length: 90 }, (_, i) => `19b5${String(i).padStart(12, '0')}`), Date.now());
    expect(told).toHaveLength(40);
    expect(encodeURIComponent(sealWatch({ ...w, told })).length).toBeLessThan(3_900);
  });
  it('forgets what was announced after a day, and keeps the newest time', () => {
    expect(remember([['a', 0], ['b', 86_300_000]], ['b', 'c'], 86_400_001)).toEqual([['b', 86_400_001], ['c', 86_400_001]]);
  });
});
