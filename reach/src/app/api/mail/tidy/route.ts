import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { ACTIONS, MAX_TIDY } from '@/lib/mail-actions';
import { threadId } from '@/lib/thread-id';
import { tidy } from '@/lib/tidy';

export const maxDuration = 60;

const body = z.object({ action: z.enum(ACTIONS), ids: z.array(threadId).min(1).max(MAX_TIDY) });

/** Mark, star, archive or delete conversations in your own Gmail. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { action, ids } = await parseBody(req, body);
  return ok(await tidy(user, action, ids));
});
