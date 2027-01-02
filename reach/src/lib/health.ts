import { jobHealth } from './delivery';
import { SEND_EVERY_MIN, TRACK_EVERY_MIN } from './scheduler';
import type { JobName } from './settings';

/** When a job was last called, and when it last got to the end without an error. In milliseconds. */
export type JobTimes = Record<JobName, { called: number | null; worked: number | null }>;

const JOBS = [
  { name: 'send', every: SEND_EVERY_MIN, what: 'Scheduled and automatic emails' },
  { name: 'track', every: TRACK_EVERY_MIN, what: 'Reply checks' },
] as const;

/** What is wrong with the scheduled jobs, in words for an email. Nothing about anyone's contacts, because anyone may read it. */
export function jobProblems(times: JobTimes, now: Date): string[] {
  return JOBS.flatMap(({ name, every, what }) => {
    const { called, worked } = times[name];
    if (jobHealth(called === null ? null : new Date(called), every, now) !== 'ok') return [`${what} have stopped: cron-job.org isn't calling SPARK. Check that its jobs are on`];
    // Nothing to compare with until it has worked once.
    if (worked !== null && jobHealth(new Date(worked), every, now) !== 'ok') return [`${what} are failing every time. Look for "cron ${name} failed" in the Vercel logs`];
    return [];
  });
}
