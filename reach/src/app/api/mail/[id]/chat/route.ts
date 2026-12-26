import { requireUser } from '@/lib/auth';
import { messageBody } from '@/lib/chat-files';
import { handle, parseBody, parseWith } from '@/lib/http';
import { startChat } from '@/lib/inbox';
import { deleteFromChat, ownChat, readChat, writeChat } from '@/lib/mail-chat';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 30;
type Ctx = { params: Promise<{ id: string }> };
const idOf = async (ctx: Ctx) => parseWith(threadId, (await ctx.params).id);

/** The team chat about one of your own emails. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  return readChat(user, await ownChat(user, await idOf(ctx)));
});

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const message = await parseBody(req, messageBody);
  return writeChat(user, await startChat(user, await idOf(ctx)), message);
});

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  return deleteFromChat(user, await ownChat(user, await idOf(ctx)), req);
});
