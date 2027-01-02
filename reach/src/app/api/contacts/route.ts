import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { requireUser } from '@/lib/auth';
import { pickEvenly } from '@/lib/batch';
import { prisma } from '@/lib/db';
import { getCampaign } from '@/lib/engine';
import { byCompany, isAuto, TEAM } from '@/lib/kind';
import { CHECK_IDS, companyKey, GROUPS } from '@/lib/logistics';
import { HttpError, handle, ok, parseBody, parseWith } from '@/lib/http';
import { assertAnyTeam, assertLead, assertTeam, canLead, ledKinds, onTeam, peopleOn, visibleTo } from '@/lib/roles';
import { inSheet, sheetTabs } from '@/lib/sheets';
import { STAGES } from '@/lib/stage';

const PAGE = 100;
/** Cards per column on the board. The sheet has the rest. */
const COLUMN = 50;
const ROW = {
  id: true, email: true, name: true, company: true, uni: true, department: true, phone: true, category: true, quote: true, item: true, status: true, stage: true, notes: true, pocName: true,
  lastFollowUp: true, nextFollowUp: true, sentAt: true, assignedToId: true, errorNote: true, batch: { select: { approval: true, sendAt: true } }, _count: { select: { comments: true } },
} as const;

const query = z.object({
  kind: kindSchema.default('FACULTY'),
  q: z.string().max(100).default(''),
  /** Food, swag or in-kind, for Logistics. */
  category: z.enum(GROUPS).optional(),
  stage: z.enum(STAGES).optional(),
  /** A user id, or "none" for contacts without a POC account. */
  owner: z.string().max(64).optional(),
  /** A sheet id, or "none" for contacts imported before sheets had names. */
  sheet: z.string().max(64).optional(),
  page: z.coerce.number().int().min(0).max(1000).default(0),
  /** Return the first cards of every status instead of a page of rows. */
  board: z.enum(['1']).optional(),
  /** Return up to this many ids that are ready to send, shared evenly across POCs, instead of a page of rows. */
  pick: z.coerce.number().int().min(1).max(500).optional(),
});

/** The contact sheet. Leads see their whole team's contacts, everyone else sees their own. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const f = parseWith(query, Object.fromEntries([...new URL(req.url).searchParams].filter(([, v]) => v !== '')));
  assertTeam(user, f.kind);
  const text = { contains: f.q.trim(), mode: 'insensitive' as const };
  const seen: Prisma.ContactWhereInput = { AND: [visibleTo(user), { kind: f.kind, status: { not: 'DUPLICATE' } }] };
  const base: Prisma.ContactWhereInput = {
    AND: [
      seen,
      inSheet(f.sheet),
      f.category ? { category: f.category } : {},
      f.owner ? { assignedToId: f.owner === 'none' ? null : f.owner } : {},
      f.q.trim() ? { OR: [{ email: text }, { name: text }, { company: text }, { uni: text }, { pocName: text }, { notes: text }, { item: text }, { phone: text }] } : {},
    ],
  };
  const where: Prisma.ContactWhereInput = f.stage ? { AND: [base, { stage: f.stage }] } : base;

  if (f.pick) {
    assertLead(user, f.kind);
    if (!isAuto(f.kind)) throw new HttpError(409, 'Logistics emails are written by hand, one vendor at a time');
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

  const orderBy: Prisma.ContactOrderByWithRelationInput[] = byCompany(f.kind) ? [{ company: 'asc' }, { email: 'asc' }] : [{ uni: 'asc' }, { email: 'asc' }];
  const [rows, total, byStage, people, sheets] = await Promise.all([
    f.board
      ? Promise.all(STAGES.map((stage) => prisma.contact.findMany({ where: { AND: [base, { stage }] }, orderBy, take: COLUMN, select: ROW }))).then((c) => c.flat())
      : prisma.contact.findMany({ where, orderBy, skip: f.page * PAGE, take: PAGE, select: ROW }),
    prisma.contact.count({ where }),
    prisma.contact.groupBy({ by: ['stage'], where: base, _count: { _all: true } }),
    canLead(user, f.kind)
      ? // Someone who left the team can still be the POC here, so their name is needed but they are not offered.
        prisma.user.findMany({
          where: { disabled: false, OR: [...peopleOn(f.kind).OR, { contacts: { some: { kind: f.kind } } }] },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, email: true, gmailConnected: true, role: true, leads: true, teams: true },
        })
      : [user],
    sheetTabs(f.kind, seen),
  ]);
  return ok({
    rows: rows.map((r) => ({ ...r, email: r.email ?? '' })),
    total,
    pageSize: PAGE,
    sheets,
    isLead: canLead(user, f.kind),
    stages: Object.fromEntries(byStage.map((s) => [s.stage, s._count._all])),
    people: people.map((p) => ({ id: p.id, name: p.name || p.email, gmailConnected: p.gmailConnected, onTeam: onTeam(p, f.kind) })),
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
  // Only Logistics keeps these.
  phone: z.string().trim().max(60).optional(),
  website: z.string().trim().max(300).optional(),
  category: z.enum(GROUPS).optional(),
  quote: z.string().trim().max(200).optional(),
  item: z.string().trim().max(200).optional(),
  checks: z.array(z.enum(CHECK_IDS)).max(CHECK_IDS.length).optional(),
});
const VENDOR_FIELDS = ['phone', 'website', 'category', 'quote', 'item', 'checks'] as const;
/** An address, tidied. */
const address = z.string().trim().toLowerCase().max(254).pipe(z.email('That is not an email address'));

/** Edit cells in the sheet. Only the team's lead can hand a contact to someone else, and only before it is emailed. */
export const PATCH = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  const { ids, assignedToId, ...fields } = await parseBody(req, edit);
  const vendor = VENDOR_FIELDS.some((f) => fields[f] !== undefined);
  const where: Prisma.ContactWhereInput = { AND: [visibleTo(user), { id: { in: ids }, ...(vendor ? { kind: 'LOGISTICS' as const } : {}) }] };

  if (assignedToId !== undefined) {
    const led = ledKinds(user);
    if (!led.length) throw new HttpError(403, 'Only leads can change the POC');
    if (assignedToId) {
      const poc = await prisma.user.findFirst({ where: { id: assignedToId, disabled: false } });
      if (!poc) throw new HttpError(400, 'That person is not an active organizer');
      const wrong = await prisma.contact.findFirst({ where: { AND: [where, { kind: { in: led.filter((k) => !onTeam(poc, k)) } }] }, select: { kind: true } });
      if (wrong) throw new HttpError(400, `${poc.name || poc.email} is not on the ${TEAM[wrong.kind].name} team, so they can't be POC here`);
    }
    // A queued email goes back to unsent: it was approved to go out from the previous person's inbox.
    const res = await prisma.contact.updateMany({
      where: { AND: [where, { kind: { in: led }, status: { in: ['PENDING', 'IN_REVIEW', 'QUEUED'] } }] },
      data: { assignedToId, pocName: '', status: 'PENDING', batchId: null, variant: null },
    });
    if (!res.count) throw new HttpError(409, 'Nothing changed. Once someone is emailed their POC stays the same, because replies go to that inbox.');
    if (!Object.keys(fields).length) return ok({ updated: res.count });
  }
  // Many at once may hold people SPARK did email, and "Not contacted" would be wrong for them.
  const picked: Prisma.ContactWhereInput = fields.stage === 'NEW' && ids.length > 1 ? { AND: [where, { sentAt: null }] } : where;
  const res = Object.keys(fields).length ? await prisma.contact.updateMany({ where: picked, data: fields }) : { count: 0 };
  // Marking someone Confirmed or Rejected also pulls any email still waiting for them.
  if (fields.stage && ['CONFIRMED', 'REJECTED', 'INTERESTED'].includes(fields.stage)) {
    await prisma.contact.updateMany({ where: { AND: [where, { status: { in: ['IN_REVIEW', 'QUEUED'] } }] }, data: { status: 'PENDING', batchId: null } });
  }
  return ok({ updated: res.count });
});

const vendor = z.object({
  company: z.string().trim().min(1, 'Who is it?').max(200),
  category: z.enum(GROUPS),
  name: z.string().trim().max(120).default(''),
  email: z.union([z.literal(''), address]).default(''),
  phone: z.string().trim().max(60).default(''),
  website: z.string().trim().max(300).default(''),
  item: z.string().trim().max(200).default(''),
});

/** Add one vendor by hand, with or without an address. Whoever adds them is their POC until a lead changes it. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertTeam(user, 'LOGISTICS');
  const { email, ...v } = await parseBody(req, vendor);
  const key = companyKey(v.company);
  const same = (await prisma.contact.findMany({ where: { kind: 'LOGISTICS', category: v.category }, select: { company: true, email: true } })).filter((c) => companyKey(c.company) === key);
  // A second person at the same company is fine, but only an address tells them apart.
  if (same.length && (!email || same.some((c) => c.email === email))) throw new HttpError(409, `${v.company} is already on the list`);
  if (email && (await prisma.contact.findUnique({ where: { email }, select: { id: true } }))) throw new HttpError(409, 'That address is already in SPARK');
  const { id } = await prisma.contact.create({ data: { ...v, email: email || null, kind: 'LOGISTICS', verification: 'VALID', assignedToId: user.id }, select: { id: true } });
  return ok({ id }, { status: 201 });
});
