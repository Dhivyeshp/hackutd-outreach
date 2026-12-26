import { requireUser } from '@/lib/auth';
import { draftReply } from '@/lib/draft-reply';
import { handle, ok, parseWith } from '@/lib/http';
import { draftInput, readMail } from '@/lib/inbox';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 60;

/** An AI draft of the next reply to an ordinary email. Only ever text in the box: the person reads, changes and sends it. */
export const POST = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const mail = await readMail(user, parseWith(threadId, (await ctx.params).id));
  return ok({ text: await draftReply(draftInput(user, mail)) });
});
