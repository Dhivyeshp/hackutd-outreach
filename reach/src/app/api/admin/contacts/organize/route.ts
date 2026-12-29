import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { readLayout } from '@/lib/ai-layout';
import { requireUser } from '@/lib/auth';
import { assertAnyLead, assertLead } from '@/lib/roles';
import { handle, HttpError, ok, parseBody } from '@/lib/http';
import { toGrid } from '@/lib/sheet-layout';

export const maxDuration = 120;

const schema = z.object({ kind: kindSchema, csv: z.string().min(1).max(4_000_000) });

/** Work out where the contacts are in a messy sheet. Saves nothing: the browser shows the result and the normal import follows. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyLead(user);
  const { kind, csv } = await parseBody(req, schema);
  assertLead(user, kind);
  const grid = toGrid(csv);
  if (kind !== 'LOGISTICS' && !grid.some((r) => r.some((c) => c.includes('@')))) throw new HttpError(400, 'There are no email addresses in this sheet');
  return ok(await readLayout(grid, kind));
});
