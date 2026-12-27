import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { MAX_SIGNATURE, setSignature, signatureOf } from '@/lib/signature';

/** What goes under the emails you write yourself. */
export const GET = handle(async () => ok({ text: await signatureOf((await requireUser()).id) }));

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { text } = await parseBody(req, z.object({ text: z.string().trim().max(MAX_SIGNATURE) }));
  await setSignature(user.id, text);
  return ok({ text });
});
