import { requireUser } from '@/lib/auth';
import { openFile } from '@/lib/chat-files';
import { handle } from '@/lib/http';

export const maxDuration = 30;

export const GET = handle(async (_req: Request, ctx: { params: Promise<{ id: string }> }) => openFile(await requireUser(), (await ctx.params).id));
