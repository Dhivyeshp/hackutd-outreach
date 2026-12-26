import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseBody } from '@/lib/http';
import { getSetting, upsertSetting } from '@/lib/settings';
import { rank, readTour, tourKey, TOURS } from '@/lib/tour';

/** Finished or skipped the tour, so it doesn't open by itself again. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { tour } = await parseBody(req, z.object({ tour: z.enum(TOURS) }));
  if (rank(tour) > rank(readTour(await getSetting(tourKey(user.id))))) await upsertSetting(tourKey(user.id), tour);
  return ok({ tour });
});
