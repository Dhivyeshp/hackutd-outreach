import { describe, expect, it, vi } from 'vitest';

vi.mock('./client-api', () => ({ api: vi.fn() }));
import { nested } from './my-labels';

const label = (name: string) => ({ id: name, name, color: null, inMenu: true, onMail: true });
describe('nested', () => {
  it('puts a label under its parent, and keeps the whole name without one', () => {
    const all = nested(['Lost/Kid', 'School', 'School/Exams', 'School/Exams/2026', 'School/Old/Art'].map(label));
    expect(all.map((s) => [s.short, s.depth])).toEqual([['Lost/Kid', 0], ['School', 0], ['Exams', 1], ['2026', 2], ['Old/Art', 1]]);
  });
});
