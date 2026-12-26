import { describe, expect, it } from 'vitest';
import { lookAgainIn } from './look-again';

const at = (local: string) => lookAgainIn(new Date(`${local}-06:00`));

describe('lookAgainIn', () => {
  it('never waits the rest of the day', () => {
    for (const t of ['08:00:00', '10:14:15', '23:30:00']) expect(at(`2026-12-26T${t}`)).toBe(0);
    expect(at('2026-12-27T02:59:59')).toBe(0);
  });
  it('waits from 3am until 8am', () => {
    expect(at('2026-12-27T03:00:00')).toBe(5 * 3600);
    expect(at('2026-12-27T07:59:30')).toBe(30);
  });
});
