import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { FOLLOW_UP_DAYS } from '@/lib/follow-up';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { DAY_MS } from '@/lib/limits';
import { visibleTo } from '@/lib/roles';

const schema = z.object({ action: z.enum(['answered', 'later']) });

/** Take something off Home without emailing: a reply dealt with elsewhere, or a follow-up to leave for another few days. */
export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const { action } = await parseBody(req, schema);
  const now = Date.now();
  const own = { AND: [{ id, assignedToId: user.id }, visibleTo(user)] };
  const res =
    action === 'answered'
      ? await prisma.contact.updateMany({ where: { ...own, status: 'REPLIED' }, data: { answeredAt: new Date(now) } })
      : await prisma.contact.updateMany({ where: { ...own, status: 'SENT' }, data: { snoozedUntil: new Date(now + FOLLOW_UP_DAYS * DAY_MS) } });
  if (!res.count) throw new HttpError(409, 'Only the POC can do this, and only while it is still open');
  return ok({ done: true });
});
