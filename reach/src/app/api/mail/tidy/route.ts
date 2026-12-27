import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { ACTIONS, endsSnooze, MAX_TIDY } from '@/lib/mail-actions';
import { forget } from '@/lib/snooze';
import { threadId } from '@/lib/thread-id';
import { tidy } from '@/lib/tidy';

export const maxDuration = 60;

const body = z.object({ action: z.enum(ACTIONS), ids: z.array(threadId).min(1).max(MAX_TIDY) });

/** Mark, star, archive or delete conversations in your own Gmail. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { action, ids } = await parseBody(req, body);
  const done = await tidy(user, action, ids);
  // Gmail has done it by now, so trouble here is no reason to say it hasn't.
  if (endsSnooze(action)) await forget(user.id, ids.filter((id) => !done.failed.includes(id))).catch((e: Error) => process.stderr.write(`snoozed emails: ${e.message}\n`));
  return ok(done);
});
