import { cronHandler } from '@/lib/cron';
import { runSendTick } from '@/lib/engine';
import { sendDue } from '@/lib/scheduled';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// People's own scheduled emails go whether or not automatic emails are on, and neither holds up the other.
const run = cronHandler('send', async () => {
  const [tick, scheduled] = await Promise.allSettled([runSendTick(), sendDue()]);
  if (scheduled.status === 'rejected') process.stderr.write(`scheduled emails failed: ${String(scheduled.reason)}\n`);
  if (tick.status === 'rejected') throw tick.reason;
  return { ...tick.value, scheduled: scheduled.status === 'fulfilled' ? scheduled.value : null };
});

export { run as GET, run as POST };
