import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { requireUser } from '@/lib/auth';
import { TEAM } from '@/lib/kind';
import { assertLead, peopleOn } from '@/lib/roles';
import { assignRoundRobin } from '@/lib/assign';
import { prisma } from '@/lib/db';
import { getCampaign } from '@/lib/engine';
import { HttpError, handle, ok, parseBody } from '@/lib/http';

export const maxDuration = 60;

const auto = z.object({
  max: z.number().int().min(1).max(5000).optional(),
  kind: kindSchema.default('FACULTY'),
  // Only these people get contacts. Omit to include everyone active on the team. Anyone not on it is left out.
  userIds: z.array(z.string().min(1)).min(1).max(200).optional(),
});

/** Auto-assign: round-robin unassigned valid contacts across the team, capped per organizer. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { max, kind, userIds } = await parseBody(req, auto);
  assertLead(user, kind);
  const campaign = await getCampaign(kind);
  const cap = max ?? campaign.maxPerOrganizer;

  const organizers = await prisma.user.findMany({ where: { ...peopleOn(kind), ...(userIds ? { id: { in: userIds } } : {}) }, select: { id: true } });
  if (organizers.length === 0) throw new HttpError(400, `Nobody to give these to. Pick someone active on the ${TEAM[kind].name} team`);
  const loads = await prisma.contact.groupBy({
    by: ['assignedToId'],
    where: { assignedToId: { in: organizers.map((o) => o.id) }, kind },
    _count: { _all: true },
  });
  const loadOf = new Map(loads.map((l) => [l.assignedToId, l._count._all]));

  const unassigned = await prisma.contact.findMany({
    // Contacts whose sheet names a POC wait for that person instead of being dealt to someone else.
    where: { assignedToId: null, pocName: '', status: 'PENDING', kind, verification: campaign.allowNonValid ? { not: 'INVALID' } : 'VALID' },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });

  const plan = assignRoundRobin(
    unassigned.map((c) => c.id),
    organizers.map((o) => ({ id: o.id, load: loadOf.get(o.id) ?? 0 })),
    cap,
  );

  const byUser = new Map<string, string[]>();
  for (const a of plan.assignments) byUser.set(a.userId, [...(byUser.get(a.userId) ?? []), a.contactId]);
  await prisma.$transaction(
    [...byUser].map(([userId, ids]) => prisma.contact.updateMany({ where: { id: { in: ids } }, data: { assignedToId: userId } })),
  );
  return ok({ assigned: plan.assignments.length, leftUnassigned: plan.unassigned.length, perOrganizerMax: cap });
});
