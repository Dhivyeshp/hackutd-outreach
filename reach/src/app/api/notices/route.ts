import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { handle, ok } from '@/lib/http';

/** Unread team chat, for the badge on Home. */
export const GET = handle(async () => {
  const user = await requireUser();
  return ok({ unread: (await prisma.notice.groupBy({ by: ['contactId'], where: { userId: user.id, readAt: null } })).length });
});
