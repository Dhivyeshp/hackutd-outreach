import { cronHandler } from '@/lib/cron';
import { runSendTick } from '@/lib/engine';
import { sendDue } from '@/lib/scheduled';
import { wakeDue } from '@/lib/snooze';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// People's own scheduled and snoozed emails go whether or not automatic emails are on, and none holds up the others.
const run = cronHandler('send', async () => {
  const [tick, scheduled, snoozed] = await Promise.allSettled([runSendTick(), sendDue(), wakeDue()]);
  if (scheduled.status === 'rejected') process.stderr.write(`scheduled emails failed: ${String(scheduled.reason)}\n`);
  if (snoozed.status === 'rejected') process.stderr.write(`snoozed emails failed: ${String(snoozed.reason)}\n`);
  if (tick.status === 'rejected') throw tick.reason;
  return { ...tick.value, scheduled: scheduled.status === 'fulfilled' ? scheduled.value : null, snoozed: snoozed.status === 'fulfilled' ? snoozed.value : null };
});

export { run as GET, run as POST };
