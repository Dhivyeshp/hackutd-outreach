import { after } from 'next/server';
import { z } from 'zod';
import { abActive, contentFor, variantFor } from '@/lib/ab';
import { decide } from '@/lib/approval';
import { requireUser } from '@/lib/auth';
import { composeEmail } from '@/lib/compose';
import { templateFileNames } from '@/lib/mail-files';
import { prisma } from '@/lib/db';
import { getCampaign, runSendTick } from '@/lib/engine';
import { handle, HttpError, ok, parseBody } from '@/lib/http';
import { parseKind, type Kind } from '@/lib/kind';
import { pushTo } from '@/lib/push';
import { assertAnyLead, assertLead, ledKinds } from '@/lib/roles';
import { senderOf } from '@/lib/sender';
import type { Stage } from '@/lib/stage';

// Approved emails start going out right after the response.
export const maxDuration = 300;

/** Sent this long ago with no answer counts as needing a follow-up. */
const QUIET_DAYS = 7;

const waitingByKind = async (led: Kind[]) => {
  const rows = await prisma.contact.groupBy({ by: ['batchId', 'kind'], where: { status: 'IN_REVIEW', kind: { in: led }, batch: { approval: 'WAITING' } } });
  const n = (k: string) => rows.filter((r) => r.kind === k).length;
  return { FACULTY: n('FACULTY'), SPONSOR: n('SPONSOR') };
};

/** Requests waiting for a yes, what was decided lately, and where every POC stands. `?count=1` is just the menu badge, `?email=id` one email as it will be sent. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyLead(user);
  const params = new URL(req.url).searchParams;
  if (params.get('count')) return ok({ waiting: await waitingByKind(ledKinds(user)) });
  const kind = parseKind(params.get('kind'));
  assertLead(user, kind);
  const open = params.get('email');
  if (open) {
    const [c, campaign] = await Promise.all([prisma.contact.findFirst({ where: { id: open, kind, status: 'IN_REVIEW' }, include: { assignedTo: true } }), getCampaign(kind)]);
    if (!c?.assignedTo) throw new HttpError(404, 'This email is no longer waiting');
    const variant = variantFor(campaign, c.id, c.variant);
    return ok({
      variant: abActive(campaign) ? variant : null,
      to: c.email,
      from: c.assignedTo.email,
      poc: c.assignedTo.name || c.assignedTo.email,
      contact: { name: c.name, title: c.title, department: c.department, industry: c.industry, website: c.website, location: c.location, lastFollowUp: c.lastFollowUp, nextFollowUp: c.nextFollowUp },
      ...composeEmail(contentFor(campaign, variant), c, senderOf(c.assignedTo)),
      attachments: await templateFileNames(kind),
    });
  }
  const quietSince = new Date(Date.now() - QUIET_DAYS * 86_400_000);
  const person = { select: { name: true, email: true } };

  const [campaign, waiting, requests, decided, users, stages, review, quiet, last] = await Promise.all([
    getCampaign(kind),
    waitingByKind(ledKinds(user)),
    prisma.batch.findMany({
      where: { kind, approval: 'WAITING', contacts: { some: { status: 'IN_REVIEW' } } },
      orderBy: { createdAt: 'asc' },
      include: { createdBy: person, contacts: { where: { status: 'IN_REVIEW' }, orderBy: [{ company: 'asc' }, { email: 'asc' }], select: { id: true, company: true, uni: true, name: true, email: true, notes: true, stage: true } } },
    }),
    prisma.batch.findMany({ where: { kind, decidedAt: { not: null } }, orderBy: { decidedAt: 'desc' }, take: 10, include: { createdBy: person, decidedBy: person } }),
    prisma.user.findMany({ where: { disabled: false }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, gmailConnected: true } }),
    prisma.contact.groupBy({ by: ['assignedToId', 'stage'], where: { kind, assignedToId: { not: null }, status: { notIn: ['DUPLICATE', 'INVALID', 'SKIPPED'] } }, _count: { _all: true } }),
    prisma.contact.groupBy({ by: ['assignedToId'], where: { kind, status: 'IN_REVIEW' }, _count: { _all: true } }),
    prisma.contact.groupBy({ by: ['assignedToId'], where: { kind, status: 'SENT', stage: 'REACHED_OUT', sentAt: { lt: quietSince } }, _count: { _all: true } }),
    prisma.contact.groupBy({ by: ['assignedToId'], where: { kind, sentAt: { not: null } }, _max: { sentAt: true } }),
  ]);

  return ok({
    waiting,
    needsApproval: campaign.needsApproval,
    requests: requests.map((b) => ({
      id: b.id,
      name: b.name,
      by: b.createdBy?.name || b.createdBy?.email || 'Someone who left',
      createdAt: b.createdAt,
      contacts: b.contacts.map((c) => ({ id: c.id, org: c.company || c.uni, name: c.name, email: c.email, notes: c.notes, stage: c.stage })),
    })),
    decided: decided.map((b) => ({
      id: b.id, name: b.name, by: b.createdBy?.name || b.createdBy?.email || '', decidedBy: b.decidedBy?.name || b.decidedBy?.email || '',
      decidedAt: b.decidedAt, asked: b.asked, approved: b.approved, note: b.note,
    })),
    people: users
      .map((u) => {
        const own = stages.filter((s) => s.assignedToId === u.id);
        const n = (s: Stage) => own.find((x) => x.stage === s)?._count._all ?? 0;
        return {
          id: u.id,
          name: u.name || u.email,
          gmailConnected: u.gmailConnected,
          assigned: own.reduce((a, s) => a + s._count._all, 0),
          notContacted: n('NEW'),
          inReview: review.find((r) => r.assignedToId === u.id)?._count._all ?? 0,
          reachedOut: n('REACHED_OUT'),
          quiet: quiet.find((r) => r.assignedToId === u.id)?._count._all ?? 0,
          interested: n('INTERESTED'),
          confirmed: n('CONFIRMED'),
          rejected: n('REJECTED'),
          lastSent: last.find((r) => r.assignedToId === u.id)?._max.sentAt ?? null,
        };
      })
      .filter((p) => p.assigned > 0),
  });
});

const ids = z.array(z.string().min(1)).max(5000).default([]);
const decision = z
  .object({ batchId: z.string().min(1).max(64), approve: ids, leaveOut: ids, note: z.string().trim().max(500).default('') })
  .refine((d) => d.approve.length + d.leaveOut.length > 0, { message: 'Nothing to decide on' });

/** Both lists come from what was on the lead's screen, so an email added a second ago is never approved unseen. */
export const POST = handle(async (req: Request) => {
  const lead = await requireUser();
  const choice = await parseBody(req, decision);
  const { askedBy, ...result } = await decide({ ...choice, lead });
  if (askedBy && askedBy !== lead.id) {
    const total = result.sent + result.back;
    after(() =>
      pushTo([askedBy], {
        title: result.sent ? `${lead.name || lead.email} approved ${result.sent} of ${total}` : `${lead.name || lead.email} sent your emails back`,
        body: choice.note || (result.sent ? 'They go out from your Gmail, one at a time' : 'Open to see which ones'),
        url: '/todo',
        tag: `decided-${choice.batchId}`,
      }),
    );
  }
  if (result.sent) {
    after(async () => {
      try {
        await runSendTick();
      } catch (err) {
        process.stderr.write(`send after approval failed: ${err instanceof Error ? err.stack : String(err)}\n`);
      }
    });
  }
  return ok(result);
});
