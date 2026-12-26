import { requireSelf, requireUser } from '@/lib/auth';
import { growFile, openFile } from '@/lib/chat-files';
import { handle, ok, parseWith } from '@/lib/http';
import { z } from 'zod';

export const maxDuration = 30;

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => openFile(await requireSelf(), (await ctx.params).id));

const start = z.coerce.number().int().min(1);

/** The next piece of a big file still being uploaded. */
export const PUT = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  return ok(await growFile(user, (await ctx.params).id, parseWith(start, new URL(req.url).searchParams.get('at')), req));
});
