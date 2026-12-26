import { requireUser } from '@/lib/auth';
import { pictureQuery, readPicture } from '@/lib/conversation';
import { handle, parseWith } from '@/lib/http';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 30;

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { m, p } = parseWith(pictureQuery, Object.fromEntries(new URL(req.url).searchParams));
  return readPicture(user, parseWith(threadId, (await ctx.params).id), m, p);
});
