import type { SessionUser } from './auth';
import type { Kind } from './kind';
import { ledKinds, teamsOf } from './roles';

export interface ShellUser {
  name: string;
  email: string;
  isAdmin: boolean;
  leads: Kind[];
  teams: Kind[];
}

/** What the page frame needs to pick someone's tabs and menu. */
export const shellUser = (u: SessionUser): ShellUser => ({ name: u.name, email: u.email, isAdmin: u.role === 'ADMIN', leads: ledKinds(u), teams: teamsOf(u) });
