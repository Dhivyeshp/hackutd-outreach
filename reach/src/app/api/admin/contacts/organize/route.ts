import { z } from 'zod';
import { readLayout } from '@/lib/ai-layout';
import { requireAdmin } from '@/lib/auth';
import { handle, HttpError, ok, parseBody } from '@/lib/http';
import { toGrid } from '@/lib/sheet-layout';

export const maxDuration = 120;

const schema = z.object({ kind: z.enum(['FACULTY', 'SPONSOR']), csv: z.string().min(1).max(4_000_000) });

/** Work out where the contacts are in a messy sheet. Saves nothing: the browser shows the result and the normal import follows. */
export const POST = handle(async (req: Request) => {
  await requireAdmin();
  const { kind, csv } = await parseBody(req, schema);
  const grid = toGrid(csv);
  if (!grid.some((r) => r.some((c) => c.includes('@')))) throw new HttpError(400, 'There are no email addresses in this sheet');
  return ok(await readLayout(grid, kind));
});
