import { z } from 'zod';
import { autoKindSchema } from '@/lib/kind-schema';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseWith } from '@/lib/http';
import { assertLead, assertTeam, sayOver } from '@/lib/roles';
import { waitingFor } from '@/lib/resume';

const query = z.object({ scope: z.enum(['all', 'team', 'me', 'person']), kind: autoKindSchema.default('FACULTY'), id: z.string().optional() });

/** How many emails would start going out if this were resumed. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const { scope, kind, id } = parseWith(query, Object.fromEntries(new URL(req.url).searchParams));
  if (scope === 'team') {
    assertLead(user, kind);
    return ok(await waitingFor({ scope, kind }));
  }
  if (scope === 'me') {
    assertTeam(user, kind);
    return ok(await waitingFor({ scope: 'person', id: user.id, kind }));
  }
  if (scope === 'all') {
    if (user.role !== 'ADMIN') throw new HttpError(403, 'Only a super admin can do this');
    return ok(await waitingFor({ scope }));
  }
  const them = id ? await prisma.user.findUnique({ where: { id } }) : null;
  if (!them || sayOver(user, them) !== 'manage') throw new HttpError(403, 'You can only manage organizers on your own team');
  return ok(await waitingFor({ scope: 'person', id: them.id }));
});
