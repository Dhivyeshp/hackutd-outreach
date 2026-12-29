import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { deliveryState, jobHealth, waitReason } from '@/lib/delivery';
import { getCampaign } from '@/lib/engine';
import { HttpError, handle, ok, parseBody, parseWith } from '@/lib/http';
import { assertAnyTeam, assertTeam, visibleTo } from '@/lib/roles';
import { SEND_EVERY_MIN, TRACK_EVERY_MIN } from '@/lib/scheduler';
import { senderState } from '@/lib/senders';
import { getGlobalPause, lastCronRun, trackedTimes } from '@/lib/settings';
import { trackOne } from '@/lib/tracker';

export const maxDuration = 60;

const VIEWS = {
  all: ['IN_REVIEW', 'QUEUED', 'SENDING', 'SENT', 'REPLIED', 'BOUNCED', 'ERROR', 'OPTED_OUT'],
  waiting: ['IN_REVIEW', 'QUEUED', 'SENDING'],
  sent: ['SENT'],
  replied: ['REPLIED', 'OPTED_OUT'],
  problems: ['BOUNCED', 'ERROR'],
} as const;
type View = keyof typeof VIEWS;

const query = z.object({
  kind: kindSchema.default('FACULTY'),
  view: z.enum(['all', 'waiting', 'sent', 'replied', 'problems']).default('all'),
  batch: z.string().max(64).optional(),
});
const UNCONFIRMED = 'Send state unconfirmed';

/** Where every email is right now, plus whether the background jobs that move them are alive. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const f = parseWith(query, Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== '')));
  assertTeam(user, f.kind);
  const mine: Prisma.ContactWhereInput = { AND: [{ kind: f.kind }, visibleTo(user)] };
  const inBatch: Prisma.ContactWhereInput = { ...mine, ...(f.batch ? { batchId: f.batch } : {}) };

  const [rows, counts, batches, batchCounts, campaign, global, sendRun, trackRun] = await Promise.all([
    prisma.contact.findMany({
      where: { ...inBatch, status: { in: [...VIEWS[f.view]] } },
      orderBy: [{ sentAt: { sort: 'desc', nulls: 'first' } }, { updatedAt: 'desc' }],
      take: 200,
      include: { assignedTo: true, batch: { select: { approval: true, sendAt: true } } },
    }),
    prisma.contact.groupBy({ by: ['status'], where: inBatch, _count: { _all: true } }),
    prisma.batch.findMany({ where: { kind: f.kind, contacts: { some: mine } }, orderBy: { createdAt: 'desc' }, take: 12, include: { createdBy: { select: { name: true, email: true } }, decidedBy: { select: { name: true, email: true } } } }),
    prisma.contact.groupBy({ by: ['batchId', 'status'], where: { ...mine, batchId: { not: null } }, _count: { _all: true } }),
    getCampaign(f.kind),
    getGlobalPause(),
    lastCronRun('send'),
    lastCronRun('track'),
  ]);
  const now = new Date();
  const tracked = await trackedTimes([...new Set(rows.flatMap((r) => (r.assignedToId ? [r.assignedToId] : [])))]);
  const system = { globalPaused: global.paused ? global.reason : null, campaignActive: campaign.active };
  const n = (view: View, list: { status: string; _count: { _all: number } }[]) =>
    list.filter((c) => (VIEWS[view] as readonly string[]).includes(c.status)).reduce((a, c) => a + c._count._all, 0);

  return ok({
    jobs: {
      send: { lastRun: sendRun, health: jobHealth(sendRun, SEND_EVERY_MIN) },
      track: { lastRun: trackRun, health: jobHealth(trackRun, TRACK_EVERY_MIN) },
    },
    counts: Object.fromEntries((Object.keys(VIEWS) as View[]).map((v) => [v, n(v, counts)])),
    batches: batches.map((b) => {
      const own = batchCounts.filter((c) => c.batchId === b.id);
      return { id: b.id, name: b.name, by: b.createdBy?.name || b.createdBy?.email || '', createdAt: b.createdAt, approval: b.approval, approvedBy: b.decidedBy?.name || b.decidedBy?.email || null, total: n('all', own), waiting: n('waiting', own), replied: own.find((c) => c.status === 'REPLIED')?._count._all ?? 0, problems: n('problems', own) };
    }),
    rows: rows.map((r) => ({
      id: r.id,
      email: r.email ?? '',
      name: r.name,
      title: r.title,
      stage: r.stage,
      notes: r.notes,
      org: r.company || r.uni,
      sender: r.assignedTo?.name || r.assignedTo?.email || '',
      variant: r.variant,
      state: deliveryState(r, r.assignedToId ? (tracked.get(r.assignedToId) ?? null) : null),
      sentAt: r.sentAt,
      repliedAt: r.repliedAt,
      bouncedAt: r.bouncedAt,
      detail: r.status === 'QUEUED' && r.batch?.sendAt && r.batch.sendAt > now ? `set for ${r.batch.sendAt.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: user.timezone })}` : r.status === 'QUEUED' && r.assignedTo ? waitReason(senderState(r.assignedTo, f.kind), system) : r.status === 'BOUNCED' || r.status === 'ERROR' ? r.errorNote : null,
      canRetry: r.status === 'ERROR' && !r.errorNote?.startsWith(UNCONFIRMED),
      // Only opens for the person who sent it, since the thread is in their mailbox.
      gmailUrl: r.gmailThreadId && r.assignedToId === user.id ? `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(user.email)}#all/${r.gmailThreadId}` : null,
    })),
  });
});

const action = z.object({
  action: z.enum(['check', 'retry', 'cancel']),
  ids: z.array(z.string().min(1)).max(500).default([]),
  batchId: z.string().max(64).optional(),
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  const body = await parseBody(req, action);
  const mine = visibleTo(user);

  if (body.action === 'check') {
    if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(400, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
    const s = await trackOne(user);
    if (s.note) throw new HttpError(502, `Could not finish checking your inbox: ${s.note}`, 'E_GMAIL_CHECK');
    return ok({ replied: s.replied, bounced: s.bounced, optedOut: s.optedOut });
  }
  if (body.action === 'retry') {
    const res = await prisma.contact.updateMany({
      where: { ...mine, id: { in: body.ids }, status: 'ERROR', NOT: { errorNote: { startsWith: UNCONFIRMED } } },
      data: { status: 'QUEUED', errorNote: null },
    });
    return ok({ updated: res.count });
  }
  if (!body.batchId && !body.ids.length) throw new HttpError(400, 'Nothing selected');
  const res = await prisma.contact.updateMany({
    where: { ...mine, status: { in: ['IN_REVIEW', 'QUEUED'] }, ...(body.batchId ? { batchId: body.batchId } : { id: { in: body.ids } }) },
    data: { status: 'PENDING', batchId: null, variant: null },
  });
  return ok({ updated: res.count });
});
