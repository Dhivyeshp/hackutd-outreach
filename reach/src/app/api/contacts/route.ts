import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireUser, type SessionUser } from '@/lib/auth';
import { pickEvenly } from '@/lib/batch';
import { prisma } from '@/lib/db';
import { getCampaign } from '@/lib/engine';
import { HttpError, handle, ok, parseBody, parseWith } from '@/lib/http';
import { STAGES } from '@/lib/stage';

const PAGE = 100;

const query = z.object({
  kind: z.enum(['FACULTY', 'SPONSOR']).default('FACULTY'),
  q: z.string().max(100).default(''),
  stage: z.enum(STAGES).optional(),
  /** A user id, or "none" for contacts without a POC account. */
  owner: z.string().max(64).optional(),
  page: z.coerce.number().int().min(0).max(1000).default(0),
  /** Return up to this many ids that are ready to send, shared evenly across POCs, instead of a page of rows. */
  pick: z.coerce.number().int().min(1).max(500).optional(),
});

const scopeOf = (user: SessionUser): Prisma.ContactWhereInput => (user.role === 'ADMIN' ? {} : { assignedToId: user.id });

/** The contact sheet. Admins see everyone's contacts, organizers see their own. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const f = parseWith(query, Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== '')));
  const text = { contains: f.q.trim(), mode: 'insensitive' as const };
  const base: Prisma.ContactWhereInput = {
    AND: [
      scopeOf(user),
      { kind: f.kind, status: { not: 'DUPLICATE' } },
      f.owner ? { assignedToId: f.owner === 'none' ? null : f.owner } : {},
      f.q.trim() ? { OR: [{ email: text }, { name: text }, { company: text }, { uni: text }, { pocName: text }, { notes: text }] } : {},
    ],
  };
  const where: Prisma.ContactWhereInput = f.stage ? { AND: [base, { stage: f.stage }] } : base;

  if (f.pick) {
    const { allowNonValid } = await getCampaign(f.kind);
    const ready = await prisma.contact.findMany({
      where: {
        AND: [
          where,
          { status: 'PENDING', stage: 'NEW', verification: allowNonValid ? { not: 'INVALID' } : 'VALID' },
          { assignedTo: { is: { gmailConnected: true, disabled: false } } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, assignedToId: true },
      take: 5000,
    });
    return ok({ ids: pickEvenly(ready, f.pick).map((c) => c.id), available: ready.length });
  }

  const [rows, total, byStage, people] = await Promise.all([
    prisma.contact.findMany({
      where,
      orderBy: f.kind === 'SPONSOR' ? [{ company: 'asc' }, { email: 'asc' }] : [{ uni: 'asc' }, { email: 'asc' }],
      skip: f.page * PAGE,
      take: PAGE,
      select: {
        id: true, email: true, name: true, company: true, uni: true, department: true, status: true, stage: true, notes: true, pocName: true,
        lastFollowUp: true, nextFollowUp: true, sentAt: true, assignedToId: true, errorNote: true,
      },
    }),
    prisma.contact.count({ where }),
    prisma.contact.groupBy({ by: ['stage'], where: base, _count: { _all: true } }),
    user.role === 'ADMIN'
      ? prisma.user.findMany({ where: { disabled: false }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, gmailConnected: true } })
      : [{ id: user.id, name: user.name, email: user.email, gmailConnected: user.gmailConnected }],
  ]);
  return ok({
    rows,
    total,
    pageSize: PAGE,
    isAdmin: user.role === 'ADMIN',
    stages: Object.fromEntries(byStage.map((s) => [s.stage, s._count._all])),
    people: people.map((p) => ({ id: p.id, name: p.name || p.email, gmailConnected: p.gmailConnected })),
  });
});

const edit = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  stage: z.enum(STAGES).optional(),
  name: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(2000).optional(),
  lastFollowUp: z.string().trim().max(200).optional(),
  nextFollowUp: z.string().trim().max(200).optional(),
  assignedToId: z.string().min(1).nullable().optional(),
});

/** Edit cells in the sheet. Only admins can hand a contact to someone else, and only before it is emailed. */
export const PATCH = handle(async (req: Request) => {
  const user = await requireUser();
  const { ids, assignedToId, ...fields } = await parseBody(req, edit);
  const where: Prisma.ContactWhereInput = { AND: [scopeOf(user), { id: { in: ids } }] };

  if (assignedToId !== undefined) {
    if (user.role !== 'ADMIN') throw new HttpError(403, 'Only admins can change the POC');
    if (assignedToId && !(await prisma.user.findFirst({ where: { id: assignedToId, disabled: false } }))) throw new HttpError(400, 'That person is not an active organizer');
    // A queued email goes back to unsent: it was approved to go out from the previous person's inbox.
    const res = await prisma.contact.updateMany({
      where: { AND: [where, { status: { in: ['PENDING', 'IN_REVIEW', 'QUEUED'] } }] },
      data: { assignedToId, pocName: '', status: 'PENDING', batchId: null, variant: null },
    });
    if (!res.count) throw new HttpError(409, 'Already emailed, so the POC stays the same (replies go to their inbox)');
    if (!Object.keys(fields).length) return ok({ updated: res.count });
  }
  const res = Object.keys(fields).length ? await prisma.contact.updateMany({ where, data: fields }) : { count: 0 };
  // Marking someone Confirmed or Rejected also pulls any email still waiting for them.
  if (fields.stage && ['CONFIRMED', 'REJECTED', 'INTERESTED'].includes(fields.stage)) {
    await prisma.contact.updateMany({ where: { AND: [where, { status: { in: ['IN_REVIEW', 'QUEUED'] } }] }, data: { status: 'PENDING', batchId: null } });
  }
  return ok({ updated: res.count });
});

