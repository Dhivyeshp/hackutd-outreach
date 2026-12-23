import type { SessionUser } from './auth';
import { prisma } from './db';
import type { Kind } from './kind';
import { ledKinds, teamsFor } from './roles';

export interface ShellUser {
  name: string;
  email: string;
  isAdmin: boolean;
  leads: Kind[];
  teams: Kind[];
}

/** What the page frame needs to pick someone's tabs and menu. */
export async function shellUser(u: SessionUser): Promise<ShellUser> {
  const own = await prisma.contact.groupBy({ by: ['kind'], where: { assignedToId: u.id, status: { not: 'DUPLICATE' } } });
  return { name: u.name, email: u.email, isAdmin: u.role === 'ADMIN', leads: ledKinds(u), teams: teamsFor(u, own.map((r) => r.kind)) };
}
