import { requireUser } from '@/lib/auth';
import { pictureQuery, readPicture } from '@/lib/conversation';
import { handle, parseWith } from '@/lib/http';
import { sharedChat } from '@/lib/mail-chat';

export const maxDuration = 30;

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { m, p } = parseWith(pictureQuery, Object.fromEntries(new URL(req.url).searchParams));
  const chat = await sharedChat(user, (await ctx.params).id);
  return readPicture(chat.owner, chat.threadId, m, p);
});
