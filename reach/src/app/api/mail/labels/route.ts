import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { gmailLabels, makeLabel } from '@/lib/gmail-labels';
import { handle, ok, parseBody } from '@/lib/http';

/** The labels in your own Gmail. */
export const GET = handle(async () => ok({ labels: await gmailLabels(await requireUser()) }));

const name = z.string().trim().min(1, 'Give the label a name').max(225).transform((s) => s.replace(/\s+/g, ' '));

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  return ok(await makeLabel(user, (await parseBody(req, z.object({ name }))).name));
});
