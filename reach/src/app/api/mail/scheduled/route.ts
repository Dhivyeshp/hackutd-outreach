import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { saveId } from '@/lib/draft-slot';
import { handle, ok, parseBody } from '@/lib/http';
import { quickTimes } from '@/lib/ready';
import { assertAnyTeam } from '@/lib/roles';
import { listScheduled, mailSchema, moveTo, schedule, sendNow, takeBack } from '@/lib/scheduled';

export const maxDuration = 60;

/** Your own emails that are set for later. Nobody else sees them. */
export const GET = handle(async () => {
  const user = await requireUser();
  return ok({ scheduled: user.viewed ? [] : await listScheduled(user.id), quick: quickTimes(new Date(), user.timezone) });
});

const id = z.string().min(1).max(64);
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('schedule'), at: z.iso.datetime(), who: z.string().trim().min(1).max(200), subject: z.string().trim().max(300).default(''), mail: mailSchema, draft: saveId.optional() }),
  z.object({ action: z.literal('move'), id, at: z.iso.datetime() }),
  z.object({ action: z.literal('back'), id }),
  z.object({ action: z.literal('now'), id }),
]);

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  const b = await parseBody(req, body);
  if (b.action === 'back') return ok(await takeBack(user, b.id));
  if (b.action === 'schedule') return ok(await schedule(user, { ...b, at: new Date(b.at) }));
  if (b.action === 'move') await moveTo(user, b.id, new Date(b.at));
  else await sendNow(user, b.id);
  return ok({ done: true });
});
