import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { MAX_TIDY } from '@/lib/mail-actions';
import { snoozeTimes } from '@/lib/ready';
import { forget, napsOf, snooze } from '@/lib/snooze';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 60;

/** What you snoozed, soonest first, and the times on offer. Doesn't ask Gmail anything. */
export const GET = handle(async () => {
  const user = await requireUser();
  return ok({ snoozed: (await napsOf(user.id)).map(({ id, at }) => ({ id, at: new Date(at).toISOString() })), quick: snoozeTimes(new Date()) });
});

/** Without a time it is no longer snoozed, and stays where it is. */
const body = z.object({ ids: z.array(threadId).min(1).max(MAX_TIDY), at: z.iso.datetime().nullable() });

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { ids, at } = await parseBody(req, body);
  if (at) return ok(await snooze(user, ids, new Date(at)));
  await forget(user.id, ids);
  return ok({ failed: [], why: null });
});
