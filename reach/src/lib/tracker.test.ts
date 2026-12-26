import { describe, expect, it } from 'vitest';
import { isTeammate, lookBackTo } from './tracker';

const day = 86_400_000;
const now = new Date('2026-12-26T12:00:00Z');
const ago = (d: number) => new Date(now.getTime() - d * day);
const from = (value: string) => ({ payload: { headers: [{ name: 'From', value }] } });

describe('lookBackTo', () => {
  it('reads two weeks when it looked recently', () => {
    expect(lookBackTo([{ sentAt: ago(100), lastCheckedAt: ago(0.02) }], now)).toEqual(ago(14));
  });
  it('goes back to the last look after a gap, with a day to spare', () => {
    expect(lookBackTo([{ sentAt: ago(78), lastCheckedAt: ago(65) }, { sentAt: ago(78), lastCheckedAt: ago(59) }], now)).toEqual(ago(66));
  });
  it('goes back to the send when it never looked, and never further than nine months', () => {
    expect(lookBackTo([{ sentAt: ago(30), lastCheckedAt: null }], now)).toEqual(ago(31));
    expect(lookBackTo([{ sentAt: ago(900), lastCheckedAt: null }], now)).toEqual(ago(270));
  });
});

describe('isTeammate', () => {
  it('knows a colleague from the company', () => {
    expect(isTeammate(from('Sam Reyes <Sam@acmutd.co>'), 'hi@atlas.example')).toBe(true);
    expect(isTeammate(from('Dana <dana@atlas.example>'), 'hi@atlas.example')).toBe(false);
    expect(isTeammate(from('x@notacmutd.co'), 'hi@atlas.example')).toBe(false);
  });
  it('still counts a reply when the contact is one of us, as in a test', () => {
    expect(isTeammate(from('sam@acmutd.co'), 'sam@acmutd.co')).toBe(false);
  });
});
