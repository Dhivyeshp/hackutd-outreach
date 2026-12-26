import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { putLabel, target } from '@/lib/labels';

/** Put a tag on something, or take it off. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { labelId, to, on } = await parseBody(req, z.object({ labelId: z.string().min(1).max(64), to: target, on: z.boolean() }));
  await putLabel(user, labelId, to, on);
  return ok({ on });
});
