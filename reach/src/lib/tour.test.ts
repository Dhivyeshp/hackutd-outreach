import { expect, it } from 'vitest';
import { readTour, tourFor, tourLeft } from './tour';

it('picks the tour by role, and after a promotion only what is new', () => {
  expect(tourFor({ role: 'ORGANIZER', leads: [] })).toBe('organizer');
  expect(tourFor({ role: 'ORGANIZER', leads: ['SPONSOR'] })).toBe('admin');
  expect(tourFor({ role: 'ADMIN', leads: [] })).toBe('super');
  expect(tourLeft('organizer', null)).toEqual({ tour: 'organizer', seen: null });
  expect(tourLeft('admin', 'organizer')).toEqual({ tour: 'admin', seen: 'organizer' });
  expect(tourLeft('organizer', 'admin')).toBeNull();
  expect(readTour('nonsense')).toBeNull();
});
