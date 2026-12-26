import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { copiesSchema } from '@/lib/copies';
import { handle, ok, parseBody, parseWith } from '@/lib/http';
import { listBox } from '@/lib/inbox';
import { fileIds } from '@/lib/mail-files';
import { assertAnyTeam } from '@/lib/roles';
import { writeNew } from '@/lib/write-mail';

export const maxDuration = 60;

const query = z.object({
  box: z.enum(['inbox', 'starred', 'sent', 'drafts', 'all', 'spam', 'trash']).default('inbox'),
  q: z.string().trim().max(300).default(''),
  page: z.string().max(100).optional(),
});

/** One page of your own Gmail: ids only. The rows come from /api/mail/rows, for the ones that changed. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const { box, q, page } = parseWith(query, Object.fromEntries(new URL(req.url).searchParams));
  return ok(await listBox(user, box, q, page));
});

const mail = z.object({
  id: z.uuid(),
  to: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  subject: z.string().trim().max(200).default(''),
  text: z.string().trim().min(1, 'Write something first').max(10_000),
  files: fileIds.default([]),
  ...copiesSchema,
});

/** Send a new email in your own words, from your own Gmail. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  const { cc, bcc, ...m } = await parseBody(req, mail);
  return ok(await writeNew(user, { ...m, copies: { cc, bcc } }));
});
