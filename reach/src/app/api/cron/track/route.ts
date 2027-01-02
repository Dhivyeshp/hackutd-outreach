import { cronHandler } from '@/lib/cron';
import { runTrackTick } from '@/lib/tracker';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const run = cronHandler('track', async () => {
  const result = await runTrackTick();
  // One person's Gmail failing is theirs to reconnect. Everyone's at once is SPARK's.
  if (Array.isArray(result) && result.length > 1 && result.every((r) => r.note?.startsWith('error:'))) throw new Error(`no inbox could be read: ${result[0].note}`);
  return result;
});

export { run as GET, run as POST };
