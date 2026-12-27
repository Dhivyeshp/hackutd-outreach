import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { writeBack } from '@/lib/conversation';
import { copiesSchema } from '@/lib/copies';
import { fileIds } from '@/lib/mail-files';
import { handle, ok, parseBody } from '@/lib/http';

export const maxDuration = 60;

const schema = z.object({
  type: z.enum(['reply', 'followup']),
  text: z.string().trim().min(1, 'Write something first').max(10_000),
  lastId: z.string().min(1).max(100),
  files: fileIds.default([]), sign: z.boolean().default(false),
  ...copiesSchema,
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { type, text, lastId, cc, bcc, files, sign } = await parseBody(req, schema);
  return ok(await writeBack(user, (await ctx.params).id, type, text, lastId, { cc, bcc }, files, sign));
});
