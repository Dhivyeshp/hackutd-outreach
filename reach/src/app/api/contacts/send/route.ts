import { after } from 'next/server';
import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { needsApproval } from '@/lib/approval';
import { abActive, contentFor, variantFor } from '@/lib/ab';
import { requireUser } from '@/lib/auth';
import { planBatch, splitVariants } from '@/lib/batch';
import { composeEmail } from '@/lib/compose';
import { prisma } from '@/lib/db';
import { hardBlock, waitReason } from '@/lib/delivery';
import { getCampaign, runSendTick } from '@/lib/engine';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { isAuto } from '@/lib/kind';
import { templateFileNames } from '@/lib/mail-files';
import { pushToLeads, pushToSenders } from '@/lib/push';
import { EXAMPLES } from '@/lib/samples';
import { assertTeam, visibleTo } from '@/lib/roles';
import { senderOf } from '@/lib/sender';
import { senderState } from '@/lib/senders';
import { getGlobalPause } from '@/lib/settings';

// The first run starts right after the response, and a run can take almost five minutes.
export const maxDuration = 300;

const schema = z.object({
  kind: kindSchema.default('FACULTY'),
  ids: z.array(z.string().min(1)).max(500),
  includeContacted: z.boolean().default(false),
  name: z.string().trim().max(80).default(''),
  /** Work out who gets it, from whom, and what it looks like, without queueing anything. */
  dryRun: z.boolean().default(true),
}).refine((d) => d.ids.length > 0 || d.dryRun, { message: 'Pick someone first' });

/** Send the template to exactly these contacts, each from its own POC's Gmail. A POC's send waits for a lead first. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { kind, ids, includeContacted, name, dryRun } = await parseBody(req, schema);
  assertTeam(user, kind);
  // Nobody picked yet: what the template looks like, with made-up details.
  if (!ids.length) {
    if (!isAuto(kind)) throw new HttpError(400, 'Pick someone first');
    const campaign = await getCampaign(kind);
    const someone = EXAMPLES[kind];
    const as = (variant: 'A' | 'B') => ({ variant, to: someone.email, from: user.email, ...composeEmail(contentFor(campaign, variant), someone, senderOf(user)) });
    return ok({ previews: abActive(campaign) ? [as('A'), as('B')] : [as('A')], attachments: await templateFileNames(kind) });
  }
  const [contacts, campaign, global] = await Promise.all([
    prisma.contact.findMany({ where: { AND: [{ id: { in: ids }, kind }, visibleTo(user)] }, include: { assignedTo: true } }),
    getCampaign(kind),
    getGlobalPause(),
  ]);
  const senders = new Map(contacts.flatMap((c) => (c.assignedTo ? [[c.assignedTo.id, c.assignedTo] as const] : [])));
  const states = new Map([...senders].map(([id, u]) => [id, senderState(u, kind)]));
  const blockedSenders = new Set([...states].filter(([, s]) => hardBlock(s)).map(([id]) => id));
  // Asking for a yes sends nothing, so a vendor already called and a POC without Gmail are both fine.
  const plan = isAuto(kind)
    ? planBatch(contacts, { includeContacted, allowNonValid: campaign.allowNonValid, blockedSenders })
    : planBatch(contacts.map((c) => ({ ...c, stage: 'NEW' as const })), { includeContacted, allowNonValid: true, blockedSenders: new Set() });
  const sending = new Set(plan.send);
  const review = needsApproval(campaign, user, kind);
  // Logistics only asks for a yes here. The email itself is written and sent by hand.
  if (!isAuto(kind) && !review) throw new HttpError(409, 'You can write to them yourself. Open the contact to start', 'E_BY_HAND');
  const chosen = contacts.filter((c) => sending.has(c.id));

  if (dryRun) {
    const system = { globalPaused: global.paused ? global.reason : null, campaignActive: campaign.active };
    const example = (v: 'A' | 'B') => {
      const c = chosen[v === 'A' ? 0 : Math.min(1, chosen.length - 1)];
      return { variant: v, to: c.email, from: c.assignedTo!.email, ...composeEmail(contentFor(campaign, v), c, senderOf(c.assignedTo!)) };
    };
    return ok({
      needsApproval: review,
      total: chosen.length,
      skipped: plan.skipped,
      senders: [...senders.values()].map((u) => ({
        id: u.id,
        name: u.name || u.email,
        email: u.email,
        count: chosen.filter((c) => c.assignedToId === u.id).length,
        // Someone who picks the time themselves needn't hear that it is night now.
        note: waitReason({ ...states.get(u.id)!, ...(review ? { inWindow: true } : {}) }, system),
      })),
      attachments: await templateFileNames(kind),
      ab: abActive(campaign) ? { percentB: campaign.abPercentB } : null,
      previews: chosen.length ? (abActive(campaign) ? [example('A'), example('B')] : [example('A')]) : [],
    });
  }

  if (!chosen.length) throw new HttpError(409, 'Nobody in this selection can be emailed', 'E_NOTHING_TO_SEND');
  const versions = abActive(campaign) ? splitVariants(chosen, campaign.abPercentB) : null;
  const idsFor = (v: 'A' | 'B') => chosen.filter((c) => (versions ? versions.get(c.id) : variantFor(campaign, c.id)) === v).map((c) => c.id);

  const result = await prisma.$transaction(async (tx) => {
    const batch = await tx.batch.create({
      data: { kind, createdById: user.id, approval: review ? 'WAITING' : 'APPROVED', name: name || `${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: user.timezone })} · ${chosen.length} contacts` },
    });
    let queued = 0;
    for (const v of ['A', 'B'] as const) {
      const res = await tx.contact.updateMany({
        // Status is checked again here, so two people sending the same selection cannot queue it twice.
        where: { id: { in: idsFor(v) }, status: 'PENDING' },
        data: { status: review ? 'IN_REVIEW' : 'QUEUED', batchId: batch.id, variant: versions ? v : null, errorNote: null },
      });
      queued += res.count;
    }
    if (!queued) throw new HttpError(409, 'Someone else just queued these contacts', 'E_NOTHING_TO_SEND');
    await tx.batch.update({ where: { id: batch.id }, data: { asked: queued, approved: review ? 0 : queued } });
    return { batchId: batch.id, queued, needsApproval: review };
  });
  if (review) {
    after(() => pushToLeads(kind, user, result.queued));
    return ok(result);
  }

  // On its own, so a notification that fails never holds up the emails.
  after(() => pushToSenders(user, result.batchId));
  after(async () => {
    try {
      await runSendTick();
    } catch (err) {
      process.stderr.write(`send after batch failed: ${err instanceof Error ? err.stack : String(err)}\n`);
    }
  });
  return ok(result);
});
