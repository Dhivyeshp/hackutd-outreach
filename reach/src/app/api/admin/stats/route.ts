import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { requireAdmin, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import type { Campaign } from '@prisma/client';
import { abActive, type Variant } from '@/lib/ab';
import { abReport } from '@/lib/ab-stats';
import { getCampaign } from '@/lib/engine';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { campaignIdFor, isAuto, parseKind, type Kind } from '@/lib/kind';
import { PROJECT_QUOTA_PAUSE_UNITS } from '@/lib/limits';
import { assertSeen } from '@/lib/resume';
import { assertLead } from '@/lib/roles';
import { getGlobalPause, quotaToday, resumeAll, setGlobalPause } from '@/lib/settings';
import { allOrganizerStats } from '@/lib/stats';

const action = z.object({
  action: z.enum(['pause_all', 'resume_all', 'resolve_alerts', 'pause_team', 'resume_team']),
  kind: kindSchema.optional(),
  /** How many waiting emails the person was shown before they resumed. */
  seen: z.number().int().min(0).optional(),
});

/** Everything the A/B panel shows, counted from when the current test started. Null when there is nothing to show. */
async function abResults(kind: Kind, campaign: Campaign) {
  const rows = await prisma.contact.findMany({
    where: {
      kind,
      variant: { in: ['A', 'B'] },
      status: { in: ['SENT', 'REPLIED', 'BOUNCED', 'OPTED_OUT'] },
      sentAt: campaign.abStartedAt ? { gte: campaign.abStartedAt } : { not: null },
    },
    select: { variant: true, status: true, stage: true, sentAt: true, repliedAt: true, assignedTo: { select: { name: true, email: true } } },
  });
  const running = abActive(campaign);
  if (!running && !rows.length) return null;
  const report = abReport(
    rows.map((r) => ({
      variant: r.variant as Variant,
      status: r.status,
      stage: r.stage,
      sentAt: r.sentAt!,
      repliedAt: r.repliedAt,
      sender: r.assignedTo?.name || r.assignedTo?.email || 'Unassigned',
    })),
  );
  return { running, percentB: campaign.abPercentB, startedAt: campaign.abStartedAt, subjects: { A: campaign.subject, B: campaign.bSubject ?? '' }, ...report };
}

export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const kind = parseKind(new URL(req.url).searchParams.get('kind'));
  assertLead(user, kind);
  const isAdmin = user.role === 'ADMIN';
  const users = await prisma.user.findMany({ where: { disabled: false }, orderBy: { createdAt: 'asc' } });
  const [stats, quota, global, alerts, unassigned, campaign] = await Promise.all([
    allOrganizerStats(users.map((u) => u.id), new Date(), kind),
    quotaToday(),
    getGlobalPause(),
    // Alerts cover both teams, and only admins can act on them.
    !isAdmin ? [] : prisma.alert.findMany({ where: { resolved: false }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.contact.count({ where: { assignedToId: null, status: 'PENDING', kind } }),
    getCampaign(kind),
  ]);
  const ab = await abResults(kind, campaign);
  return ok({
    isAdmin,
    // A lead sees the people working on their team, not everyone invited.
    organizers: users.filter((u) => isAdmin || stats.get(u.id)!.assigned > 0).map((u) => ({
      id: u.id,
      name: u.name || u.email,
      email: u.email,
      paused: u.paused,
      pausedReason: u.pausedReason,
      gmailConnected: u.gmailConnected,
      stats: stats.get(u.id),
    })),
    quota: { used: quota, pauseAt: PROJECT_QUOTA_PAUSE_UNITS },
    global,
    teamPaused: !campaign.active,
    alerts,
    unassigned,
    ab,
  });
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { action: a, kind, seen } = await parseBody(req, action);
  if (a === 'pause_team' || a === 'resume_team') {
    if (!kind) throw new HttpError(400, 'Which team?');
    assertLead(user, kind);
    if (!isAuto(kind)) throw new HttpError(400, "This team doesn't send automatic emails");
    if (a === 'resume_team') await assertSeen({ scope: 'team', kind }, seen);
    await getCampaign(kind);
    await prisma.campaign.update({ where: { id: campaignIdFor(kind) }, data: { active: a === 'resume_team' } });
    return ok({ done: a });
  }
  await requireAdmin();
  if (a === 'resume_all') await assertSeen({ scope: 'all' }, seen);
  if (a === 'pause_all') await setGlobalPause(true, 'turned off by a super admin');
  if (a === 'resume_all') await resumeAll();
  if (a === 'resolve_alerts') await prisma.alert.updateMany({ where: { resolved: false }, data: { resolved: true } });
  return ok({ done: a });
});
