import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseWith } from '@/lib/http';
import { listBox } from '@/lib/inbox';

export const maxDuration = 30;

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
