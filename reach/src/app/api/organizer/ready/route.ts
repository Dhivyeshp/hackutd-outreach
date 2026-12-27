import { after } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { runSendTick } from '@/lib/engine';
import { handle, ok, parseBody } from '@/lib/http';
import { release } from '@/lib/ready';
import { assertAnyTeam } from '@/lib/roles';

export const maxDuration = 300;

const body = z.object({ batchId: z.string().min(1).max(64), when: z.union([z.literal('now'), z.iso.datetime()]) });

/** Send what a lead approved, now or at a time the POC picks. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  const { batchId, when } = await parseBody(req, body);
  const count = await release(user, batchId, when === 'now' ? when : new Date(when));
  if (when === 'now') {
    after(async () => {
      try {
        await runSendTick();
      } catch (err) {
        process.stderr.write(`send after release failed: ${err instanceof Error ? err.stack : String(err)}\n`);
      }
    });
  }
  return ok({ count });
});
