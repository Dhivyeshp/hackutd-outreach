import { describe, expect, it } from 'vitest';
import { lookAgainIn } from './look-again';

const at = (local: string) => lookAgainIn(new Date(`${local}-06:00`));

describe('lookAgainIn', () => {
  it('waits for the next quarter hour in the day', () => {
    expect(at('2026-12-26T10:00:00')).toBe(900);
    expect(at('2026-12-26T10:14:15')).toBe(45);
    expect(at('2026-12-26T22:50:00')).toBe(600);
  });
  it('waits until 7am at night', () => {
    expect(at('2026-12-26T23:00:00')).toBe(8 * 3600);
    expect(at('2026-12-27T06:59:30')).toBe(30);
    expect(at('2026-12-27T07:00:00')).toBe(900);
  });
});
