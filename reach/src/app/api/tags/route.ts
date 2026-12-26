import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { createLabel, labelName, labelsFor } from '@/lib/labels';

export const GET = handle(async () => ok(await labelsFor(await requireUser())));

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { name } = await parseBody(req, z.object({ name: labelName }));
  return ok(await createLabel(user, name));
});
