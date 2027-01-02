import { after } from 'next/server';
import { requireCron } from './auth';
import { handle, ok } from './http';
import { jobDue } from './scheduler';
import { recordCronOk, recordCronRun, type JobName } from './settings';

/**
 * Build a cron route handler. External schedulers (cron-job.org) give up after ~30s, but a send tick takes
 * minutes (25-45s between emails). So reply immediately and keep working after the response is sent.
 * Add ?wait=1 to run synchronously and get the result back (handy for manual debugging).
 */
export function cronHandler<T>(name: JobName, run: () => Promise<T>) {
  return handle(async (req: Request) => {
    requireCron(req);
    const wait = new URL(req.url).searchParams.get('wait') === '1';
    if (!wait && !jobDue(name, new Date())) return ok({ accepted: false, job: name, reason: 'Not due yet' }, { status: 202 });
    await recordCronRun(name);
    const work = async () => {
      const result = await run();
      await recordCronOk(name);
      return result;
    };
    if (wait) return ok(await work());

    after(async () => {
      try {
        await work();
      } catch (err) {
        process.stderr.write(`cron ${name} failed: ${err instanceof Error ? err.stack : String(err)}\n`);
      }
    });
    return ok({ accepted: true, job: name }, { status: 202 });
  });
}
