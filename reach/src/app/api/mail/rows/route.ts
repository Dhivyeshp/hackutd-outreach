import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { PAGE, rowsFor } from '@/lib/inbox';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 30;

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { ids } = await parseBody(req, z.object({ ids: z.array(threadId).min(1).max(PAGE) }));
  return ok({ rows: await rowsFor(user, ids) });
});
