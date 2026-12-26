import type { Ranked } from './roles';

/** Which tour someone gets; `admin` is a team lead's. Each one includes the steps of the ones before it. */
export const TOURS = ['organizer', 'admin', 'super'] as const;
export type TourKind = (typeof TOURS)[number];

export const tourFor = (u: Pick<Ranked, 'role' | 'leads'>): TourKind => (u.role === 'ADMIN' ? 'super' : u.leads.length ? 'admin' : 'organizer');
export const rank = (t: TourKind | null): number => (t ? TOURS.indexOf(t) + 1 : 0);
/** What is still to be shown. After a promotion that is only the new part, and nothing after stepping down. */
export const tourLeft = (now: TourKind, seen: TourKind | null) => (rank(seen) >= rank(now) ? null : { tour: now, seen });
export const tourKey = (userId: string) => `tour:${userId}`;
export const readTour = (v: string | null | undefined): TourKind | null => TOURS.find((t) => t === v) ?? null;
