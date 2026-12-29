import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { getCampaign, starterFor } from '@/lib/engine';
import { handle, ok, parseBody } from '@/lib/http';
import { campaignIdFor } from '@/lib/kind';
import { GROUPS, starterId, type Group } from '@/lib/logistics';
import { assertLead } from '@/lib/roles';

const text = (max: number, what: string) => z.string().trim().min(1, what).max(max);
const starter = z.object({ subject: text(200, 'Every first email needs a subject'), body: text(10_000, 'Write something in every first email') });
const update = z.object({
  starters: z.object({ FOOD: starter, SWAG: starter, INKIND: starter }),
  followUpBody: text(5_000, 'Write something in the follow-up'),
  followUpMore: z.array(text(5_000, 'Write something in every follow-up, or remove the empty one')).max(2),
  needsApproval: z.boolean(),
  footer: z.boolean(),
});

/** Logistics' own templates: one first email for each kind of vendor, and the follow-ups they share. */
export const GET = handle(async () => {
  assertLead(await requireUser(), 'LOGISTICS');
  const [{ followUpBody, followUpMore, needsApproval, footer }, ...rows] = await Promise.all([getCampaign('LOGISTICS'), ...GROUPS.map((g) => starterFor(g))]);
  const starters = Object.fromEntries(GROUPS.map((g, i) => [g, { subject: rows[i].subject, body: rows[i].body }])) as Record<Group, { subject: string; body: string }>;
  return ok({ starters, followUpBody, followUpMore, needsApproval, footer });
});

export const PUT = handle(async (req: Request) => {
  assertLead(await requireUser(), 'LOGISTICS');
  const { starters, ...team } = await parseBody(req, update);
  // Both make their row the first time, so there is one to update.
  await Promise.all([getCampaign('LOGISTICS'), ...GROUPS.map((g) => starterFor(g))]);
  await prisma.$transaction([
    prisma.campaign.update({ where: { id: campaignIdFor('LOGISTICS') }, data: team }),
    ...GROUPS.map((g) => prisma.campaign.update({ where: { id: starterId(g) }, data: starters[g] })),
  ]);
  return ok({ saved: true });
});
