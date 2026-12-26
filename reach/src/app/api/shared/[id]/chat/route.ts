import { requireUser } from '@/lib/auth';
import { messageBody } from '@/lib/chat-files';
import { handle, parseBody } from '@/lib/http';
import { deleteFromChat, readChat, sharedChat, writeChat } from '@/lib/mail-chat';

type Ctx = { params: Promise<{ id: string }> };

/** The team chat about a teammate's email you were tagged on. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  return readChat(user, await sharedChat(user, (await ctx.params).id));
});

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const message = await parseBody(req, messageBody);
  return writeChat(user, await sharedChat(user, (await ctx.params).id), message);
});

export const DELETE = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  return deleteFromChat(user, await sharedChat(user, (await ctx.params).id), req);
});
