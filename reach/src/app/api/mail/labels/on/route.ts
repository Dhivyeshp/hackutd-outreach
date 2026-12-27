import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { putLabels } from '@/lib/gmail-labels';
import { handle, ok, parseBody } from '@/lib/http';
import { MAX_TIDY } from '@/lib/mail-actions';
import { labelId, threadId } from '@/lib/thread-id';

export const maxDuration = 60;

const some = z.array(labelId).max(20).default([]);
const body = z.object({ ids: z.array(threadId).min(1).max(MAX_TIDY), add: some, remove: some }).refine((b) => b.add.length + b.remove.length > 0, 'Pick a label');

/** Put your own Gmail labels on conversations, or take them off. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { ids, ...change } = await parseBody(req, body);
  return ok(await putLabels(user, ids, change));
});
