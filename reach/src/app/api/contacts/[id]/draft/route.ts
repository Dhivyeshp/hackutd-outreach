import { requireUser } from '@/lib/auth';
import { readConversation } from '@/lib/conversation';
import { prisma } from '@/lib/db';
import { draftReply } from '@/lib/draft-reply';
import { HttpError, handle, ok } from '@/lib/http';
import { visibleTo } from '@/lib/roles';

export const maxDuration = 60;

/** An AI draft of the next reply. It is only ever text in the box: the POC reads, changes and sends it. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const c = await prisma.contact.findFirst({ where: { AND: [{ id: (await ctx.params).id, assignedToId: user.id }, visibleTo(user)] }, include: { assignedTo: true } });
  if (!c) throw new HttpError(403, "Only this contact's POC can write to them");
  const emails = await readConversation(c);
  if (!emails.some((e) => !e.mine && !e.automatic)) throw new HttpError(409, "They haven't replied yet");
  return ok({ text: await draftReply({ sender: user.name || user.email, org: c.company || c.uni, name: c.name, notes: c.notes, emails }) });
});
