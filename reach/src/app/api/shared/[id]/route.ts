import { requireUser } from '@/lib/auth';
import { handle, ok } from '@/lib/http';
import { readMail } from '@/lib/inbox';
import { sharedChat } from '@/lib/mail-chat';

export const maxDuration = 30;

/** A teammate's email you were tagged on: to read, not to answer. */
export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const chat = await sharedChat(user, (await ctx.params).id);
  const mail = await readMail(chat.owner, chat.threadId, `/api/shared/${chat.id}/picture`);
  return ok({ ...mail, answer: null, prompt: null, contact: null, state: null, labels: [], drafted: false, owner: chat.owner.name || chat.owner.email });
});
