import { after } from 'next/server';
import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { accessOf } from '@/lib/access';
import { requireUser, type SessionUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { GmailClient } from '@/lib/gmail';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { KINDS } from '@/lib/kind';
import { HARD_MAX_DAILY } from '@/lib/limits';
import { assertSeen } from '@/lib/resume';
import { assertAnyLead, ledKinds, sayOver, settleTeams, teamsOf } from '@/lib/roles';
import { allOrganizerStats } from '@/lib/stats';

/** Kept apart from a super admin's pause and the safety ones, which a lead can't lift. */
const TEAM_PAUSE = 'a team lead paused you';

const domain = () => (process.env.ALLOWED_DOMAIN ?? 'acmutd.co').toLowerCase();

const kinds = z.array(kindSchema).max(KINDS.length);
const invite = z.object({
  email: z.string().email().max(254).transform((e) => e.toLowerCase()),
  name: z.string().max(120).optional(),
  role: z.enum(['ADMIN', 'ORGANIZER']).default('ORGANIZER'),
  teams: kinds.default([]),
  leads: kinds.default([]),
});

const patch = z.object({
  id: z.string().min(1),
  role: z.enum(['ADMIN', 'ORGANIZER']).optional(),
  teams: kinds.optional(),
  leads: kinds.optional(),
  paused: z.boolean().optional(),
  seen: z.number().int().min(0).optional(),
  disabled: z.boolean().optional(),
  senderTitle: z.string().trim().min(1).max(80).optional(),
  rampEnabled: z.boolean().optional(),
  dailyCap: z.number().int().min(0).max(HARD_MAX_DAILY).optional(),
  timezone: z.string().max(64).optional(),
});

export const GET = handle(async () => {
  const viewer = await requireUser();
  assertAnyLead(viewer);
  const users = await prisma.user.findMany({ orderBy: { createdAt: 'asc' } });
  // Leads see who is on their own team, and settings only for the people they manage.
  const led = ledKinds(viewer);
  if (viewer.role !== 'ADMIN') {
    return ok(
      users.filter((u) => teamsOf(u).some((k) => led.includes(k))).map((u) => {
        const say = u.disabled ? null : sayOver(viewer, u);
        return {
          id: u.id, email: u.email, name: u.name, say, access: accessOf(u)?.label ?? '', teams: teamsOf(u).filter((k) => led.includes(k)), gmailConnected: u.gmailConnected, disabled: u.disabled,
          ...(say === 'manage' ? { role: u.role, leads: u.leads, dailyCap: Math.min(u.dailyCap, HARD_MAX_DAILY), rampEnabled: u.rampEnabled, paused: u.paused, pausedReason: u.pausedReason, senderTitle: u.senderTitle, canResume: u.pausedReason === TEAM_PAUSE } : {}),
        };
      }),
    );
  }
  const stats = await allOrganizerStats(users.map((u) => u.id));
  return ok(
    users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      say: 'manage',
      canResume: true,
      access: accessOf(u)?.label ?? '',
      role: u.role,
      teams: teamsOf(u),
      leads: u.leads,
      timezone: u.timezone,
      gmailConnected: u.gmailConnected,
      dailyCap: Math.min(u.dailyCap, HARD_MAX_DAILY),
      rampEnabled: u.rampEnabled,
      paused: u.paused,
      pausedReason: u.pausedReason,
      disabled: u.disabled,
      senderTitle: u.senderTitle,
      stats: stats.get(u.id),
    })),
  );
});

export const POST = handle(async (req: Request) => {
  const admin = await requireUser();
  assertAnyLead(admin);
  const body = await parseBody(req, invite);
  if (body.email.split('@')[1] !== domain()) throw new HttpError(400, `Email must be @${domain()}`);
  if (admin.role !== 'ADMIN') return inviteToTeam(admin, body);
  const access = { role: body.role, ...settleTeams({ teams: body.teams, leads: [] }, { leads: body.leads }) };
  if (access.role !== 'ADMIN' && !access.teams.length) throw new HttpError(400, 'Pick a team for them, or make them a super admin');
  // Inviting someone who is already here sets their access again.
  if (body.email === admin.email && access.role !== 'ADMIN') throw new HttpError(400, 'You cannot demote yourself');
  const user = await prisma.user.upsert({
    where: { email: body.email },
    update: { ...access, disabled: false },
    create: { email: body.email, name: body.name ?? '', ...access },
  });
  return ok({ id: user.id }, { status: 201 });
});

/** A lead brings an organizer onto a team they run. Someone already here only gains the team: nothing else about them changes. */
async function inviteToTeam(lead: SessionUser, body: z.infer<typeof invite>) {
  if (body.role !== 'ORGANIZER' || body.leads.length) throw new HttpError(403, 'Only a super admin can make someone a lead');
  if (!body.teams.length) throw new HttpError(400, 'Pick a team for them');
  if (!body.teams.every((k) => lead.leads.includes(k))) throw new HttpError(403, 'You can only add people to your own team');
  const known = await prisma.user.findUnique({ where: { email: body.email } });
  if (known?.disabled) throw new HttpError(403, 'Their account is disabled. A super admin can turn it back on');
  if (known && (known.role === 'ADMIN' || known.leads.length)) throw new HttpError(403, "They're an admin already. Only a super admin can change their teams");
  const user = known
    ? await prisma.user.update({ where: { id: known.id }, data: { teams: settleTeams(known, { teams: [...known.teams, ...body.teams] }).teams } })
    : await prisma.user.create({ data: { email: body.email, name: body.name ?? '', role: 'ORGANIZER', ...settleTeams({ teams: [], leads: [] }, { teams: body.teams }) } });
  return ok({ id: user.id }, { status: 201 });
}

/** What a lead may change: an organizer's settings on their own team, and whether they are on it. */
async function patchByLead(lead: SessionUser, { id, teams, paused, seen, dailyCap, rampEnabled, senderTitle, ...rest }: z.infer<typeof patch>) {
  if (Object.values(rest).some((v) => v !== undefined)) throw new HttpError(403, 'Only a super admin can change that');
  const them = await prisma.user.findUnique({ where: { id } });
  const say = them && !them.disabled ? sayOver(lead, them) : null;
  if (!them || !say) throw new HttpError(403, 'You can only manage organizers on your own team');
  const settings = Object.fromEntries(Object.entries({ dailyCap, rampEnabled, senderTitle }).filter(([, v]) => v !== undefined));
  if (say === 'remove' && (paused !== undefined || Object.keys(settings).length)) throw new HttpError(403, "They're on another team too, so a super admin sets this");
  const data: Record<string, unknown> = { ...settings };
  if (teams) {
    if (!teams.every((k) => lead.leads.includes(k) || them.teams.includes(k))) throw new HttpError(403, 'You can only add people to your own team');
    // Another team's place is not theirs to take away.
    data.teams = settleTeams(them, { teams: [...them.teams.filter((k) => !lead.leads.includes(k)), ...teams] }).teams;
  }
  if (paused === true && !them.paused) Object.assign(data, { paused: true, pausedReason: TEAM_PAUSE, pausedUntil: null, pausedByAdmin: true });
  if (paused === false && them.paused) {
    if (them.pausedReason !== TEAM_PAUSE) throw new HttpError(403, "A super admin or a safety check paused them, so only a super admin can resume");
    await assertSeen({ scope: 'person', id }, seen);
    Object.assign(data, { paused: false, pausedReason: null, pausedUntil: null, pausedByAdmin: false });
  }
  if (Object.keys(data).length) await prisma.user.update({ where: { id }, data });
  return ok({ updated: true });
}

export const PATCH = handle(async (req: Request) => {
  const admin = await requireUser();
  assertAnyLead(admin);
  const body = await parseBody(req, patch);
  if (admin.role !== 'ADMIN') return patchByLead(admin, body);
  const { id, paused, seen, disabled, teams, leads, ...fields } = body;
  if (fields.timezone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: fields.timezone });
    } catch {
      throw new HttpError(400, 'Unknown timezone');
    }
  }
  if (id === admin.id && (fields.role === 'ORGANIZER' || disabled)) throw new HttpError(400, 'You cannot demote or disable yourself');
  if (fields.role === 'ORGANIZER' && (await prisma.user.count({ where: { role: 'ADMIN', disabled: false, id: { not: id } } })) === 0) {
    throw new HttpError(400, 'There must be at least one super admin');
  }

  const data: Record<string, unknown> = { ...fields };
  if (teams || leads) Object.assign(data, settleTeams(await prisma.user.findUniqueOrThrow({ where: { id }, select: { teams: true, leads: true } }), { teams, leads }));
  if (paused === true) Object.assign(data, { paused: true, pausedReason: 'manual', pausedUntil: null, pausedByAdmin: true });
  if (paused === false) {
    await assertSeen({ scope: 'person', id }, seen);
    // Resume restarts bounce counting so the same old bounces cannot instantly re-pause the user.
    Object.assign(data, { paused: false, pausedReason: null, pausedUntil: null, pausedByAdmin: false, bounceCheckSince: new Date() });
  }
  if (disabled === true) {
    Object.assign(data, { disabled: true, paused: true, pausedReason: 'disabled', gmailConnected: false, encryptedRefreshToken: null });
  }
  if (disabled === false) Object.assign(data, { disabled: false });

  const key = disabled ? (await prisma.user.findUnique({ where: { id }, select: { encryptedRefreshToken: true } }))?.encryptedRefreshToken : null;
  await prisma.user.update({ where: { id }, data });
  if (key) after(() => GmailClient.revoke(key));
  return ok({ updated: true });
});
