import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { copiesSchema } from '@/lib/copies';
import { saveId } from '@/lib/draft-slot';
import { fileIds } from '@/lib/mail-files';
import { handle, ok, parseBody, parseWith } from '@/lib/http';
import { answerMail, readMail } from '@/lib/inbox';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

/** One conversation out of your own Gmail. */
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  return ok(await readMail(user, parseWith(threadId, (await ctx.params).id)));
});

const answer = z.object({ text: z.string().trim().min(1, 'Write something first').max(10_000), lastId: threadId, files: fileIds.default([]), sign: z.boolean().default(false), draft: saveId.optional(), ...copiesSchema });

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { text, lastId, cc, bcc, files, sign, draft } = await parseBody(req, answer);
  return ok(await answerMail(user, parseWith(threadId, (await ctx.params).id), text, lastId, { cc, bcc }, files, sign, draft));
});
