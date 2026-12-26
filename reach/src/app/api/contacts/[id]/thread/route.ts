import { requireUser } from '@/lib/auth';
import { followUpTexts, othersOn, readConversation } from '@/lib/conversation';
import { prisma } from '@/lib/db';
import { draftPrompt } from '@/lib/draft-reply';
import { followUpDue, MAX_FOLLOW_UPS } from '@/lib/follow-up';
import { HttpError, handle, ok } from '@/lib/http';
import { openTo, visibleTo } from '@/lib/roles';

export const maxDuration = 30;

/** Everything on one contact's page except the chat: who they are, the emails, and what can be done next. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const find = () => prisma.contact.findFirst({ where: { AND: [{ id }, openTo(user)] }, include: { assignedTo: true } });
  const found = await find();
  if (!found) throw new HttpError(404, "This contact doesn't exist, or it isn't shared with you");

  let problem: string | null = null;
  const emails = await readConversation(found).catch((e: unknown) => {
    if (!(e instanceof HttpError)) throw e;
    problem = e.message;
    return [];
  });
  // Reading the thread can turn up a reply, so look again.
  const c = (await find()) ?? found;
  const poc = c.assignedTo;
  const due = followUpDue(c);
  const mine = poc?.id === user.id;
  const canEdit = !!(await prisma.contact.findFirst({ where: { AND: [{ id }, visibleTo(user)] }, select: { id: true } }));
  return ok({
    contact: {
      id: c.id, kind: c.kind, email: c.email, name: c.name, org: c.company || c.uni, title: c.title, notes: c.notes, status: c.status, stage: c.stage, followUps: c.followUps, answered: !!c.answeredAt,
      threadId: mine ? c.gmailThreadId : null,
    },
    poc: poc && (poc.name || poc.email),
    mine,
    canEdit,
    emails,
    problem,
    others: mine && c.status === 'REPLIED' ? othersOn(emails, user.email) : [],
    lastId: emails.at(-1)?.id ?? null,
    followUp: due && { due, texts: poc ? await followUpTexts(c, poc) : [] },
    followedUpEnough: c.status === 'SENT' && c.followUps >= MAX_FOLLOW_UPS,
    prompt: mine && c.status === 'REPLIED' ? draftPrompt({ sender: user.name || user.email, org: c.company || c.uni, name: c.name, notes: c.notes, emails: emails.map((e) => ({ ...e, mine: e.ours })) }) : null,
  });
});
