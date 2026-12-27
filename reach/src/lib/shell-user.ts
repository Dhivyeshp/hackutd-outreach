import type { SessionUser } from './auth';
import type { Kind } from './kind';
import { newsFor, type Live } from './live';
import { ledKinds, teamsOf } from './roles';
import { getSetting } from './settings';
import { readTour, tourFor, tourKey, tourLeft, type TourKind } from './tour';

export interface ShellUser {
  name: string;
  email: string;
  isAdmin: boolean;
  leads: Kind[];
  teams: Kind[];
  gmailConnected: boolean;
  /** The tour to open by itself: null once it was finished or skipped. */
  welcome: { tour: TourKind; seen: TourKind | null } | null;
  /** A super admin is looking at SPARK as this person. */
  viewed: boolean;
  /** Where Pusher says there is a notification for them. */
  news: Live | null;
}

/** What the page frame needs to pick someone's tabs and menu. */
export async function shellUser(u: SessionUser): Promise<ShellUser> {
  const welcome = u.viewed ? null : tourLeft(tourFor(u), readTour(await getSetting(tourKey(u.id))));
  return { name: u.name, email: u.email, isAdmin: u.role === 'ADMIN', leads: ledKinds(u), teams: teamsOf(u), gmailConnected: u.gmailConnected, welcome, viewed: u.viewed, news: u.viewed ? null : newsFor(u.id) };
}
