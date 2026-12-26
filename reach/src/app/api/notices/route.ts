import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { dueNow, REPLIES_WAITING } from '@/lib/follow-up';
import { handle, ok } from '@/lib/http';
import { parseKind } from '@/lib/kind';
import { assertTeam, teamsOf } from '@/lib/roles';

/** The number beside Inbox: replies to answer, follow-ups due and contacts with unread team chat. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const kind = parseKind(new URL(req.url).searchParams.get('kind'));
  assertTeam(user, kind);
  const [work, chats, mailChats] = await Promise.all([
    prisma.contact.count({ where: { AND: [{ assignedToId: user.id, kind }, { OR: [REPLIES_WAITING, dueNow(new Date())] }] } }),
    prisma.notice.groupBy({ by: ['contactId'], where: { userId: user.id, readAt: null, contact: { kind: { in: teamsOf(user) } } } }),
    user.viewed ? [] : prisma.mailNotice.groupBy({ by: ['chatId'], where: { userId: user.id, readAt: null } }),
  ]);
  return ok({ waiting: work + chats.length + mailChats.length });
});
