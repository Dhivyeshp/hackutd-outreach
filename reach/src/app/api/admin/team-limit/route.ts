import { z } from 'zod';
import { requireAdmin, requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { TEAM_MAX_DAILY } from '@/lib/limits';
import { assertAnyLead } from '@/lib/roles';
import { upsertSetting } from '@/lib/settings';
import { teamDay } from '@/lib/stats';

const body = z.object({ cap: z.number().int().min(0).max(TEAM_MAX_DAILY) });

export const GET = handle(async () => {
  assertAnyLead(await requireUser());
  return ok(await teamDay());
});

export const PATCH = handle(async (req: Request) => {
  await requireAdmin();
  const { cap } = await parseBody(req, body);
  await upsertSetting('teamDailyCap', String(cap));
  return ok(await teamDay());
});
