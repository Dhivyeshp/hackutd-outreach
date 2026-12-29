import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { FOLLOW_UP_DAYS } from '@/lib/follow-up';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { DAY_MS } from '@/lib/limits';
import { visibleTo } from '@/lib/roles';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['answered', 'later']) }),
  z.object({ action: z.enum(['called', 'form']), note: z.string().trim().max(1000).default('') }),
  z.object({ action: z.literal('email'), email: z.string().trim().toLowerCase().max(254).pipe(z.email('That is not an email address')) }),
]);

const SAID = { called: 'Called them', form: 'Filled out their form' };

/** Take something off Home without emailing: a reply dealt with elsewhere, or a follow-up to leave for another few days. For a vendor, also note a call or a form, or fill in an address found later. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const body = await parseBody(req, schema);
  const { action } = body;
  const now = Date.now();
  const vendor: Prisma.ContactWhereInput = { AND: [{ id, kind: 'LOGISTICS' }, visibleTo(user)] };
  if (body.action === 'email') {
    if (await prisma.contact.findUnique({ where: { email: body.email }, select: { id: true } })) throw new HttpError(409, 'That address is already in SPARK');
    // An address someone was already written at stays, because their conversation hangs on it.
    const { count } = await prisma.contact.updateMany({ where: { AND: [vendor, { sentAt: null, status: { in: ['PENDING', 'INVALID'] } }] }, data: { email: body.email, status: 'PENDING', verification: 'VALID' } });
    if (!count) throw new HttpError(409, "Their address can't be changed here any more");
    return ok({ done: true });
  }
  if (body.action === 'called' || body.action === 'form') {
    const on = new Date(now).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: user.timezone });
    const said = SAID[body.action];
    if (!(await prisma.contact.findFirst({ where: vendor, select: { id: true } }))) throw new HttpError(404, "This contact doesn't exist, or it isn't shared with you");
    await prisma.$transaction([
      prisma.contact.updateMany({ where: { id, stage: 'NEW' }, data: { stage: 'REACHED_OUT' } }),
      prisma.contact.update({ where: { id }, data: { lastFollowUp: `${said === SAID.called ? 'Called' : 'Form'} ${on}` } }),
      prisma.comment.create({ data: { contactId: id, authorId: user.id, body: body.note ? `${said}. ${body.note}` : `${said}.` } }),
    ]);
    return ok({ done: true });
  }
  const own = { AND: [{ id, assignedToId: user.id }, visibleTo(user)] };
  const res =
    action === 'answered'
      ? await prisma.contact.updateMany({ where: { ...own, status: 'REPLIED' }, data: { answeredAt: new Date(now) } })
      : await prisma.contact.updateMany({ where: { ...own, status: 'SENT' }, data: { snoozedUntil: new Date(now + FOLLOW_UP_DAYS * DAY_MS) } });
  if (!res.count) throw new HttpError(409, 'Only the POC can do this, and only while it is still open');
  return ok({ done: true });
});
