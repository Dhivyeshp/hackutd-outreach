import { unstable_cache } from 'next/cache';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { jobProblems, type JobTimes } from '@/lib/health';
import { minutesIntoDay } from '@/lib/scheduler';

export const dynamic = 'force-dynamic';

const SLOT_MS = 10 * 60_000;
/** One look for each ten minutes, whoever asks and however often, so nobody can keep the database awake with this. */
const timesIn = (slot: number) =>
  unstable_cache(
    async (): Promise<JobTimes> => {
      const rows = await prisma.setting.findMany({ where: { key: { in: ['cronRun:send', 'cronOk:send', 'cronRun:track', 'cronOk:track'] } } });
      const at = (key: string) => Number(rows.find((r) => r.key === key)?.value) || null;
      return { send: { called: at('cronRun:send'), worked: at('cronOk:send') }, track: { called: at('cronRun:track'), worked: at('cronOk:track') } };
    },
    ['health', String(slot)],
    { revalidate: 3_600 },
  )();

/** Whether the scheduled jobs are working, for .github/workflows/watch.yml. Open to anyone: it says nothing else. */
export async function GET() {
  const now = new Date();
  const say = (problems: string[]) => NextResponse.json({ ok: !problems.length, problems }, { status: problems.length ? 503 : 200, headers: { 'cache-control': 'no-store' } });
  // The jobs are off at night, and the database sleeps.
  if (minutesIntoDay(now) === null) return say([]);
  try {
    return say(jobProblems(await timesIn(Math.floor(now.getTime() / SLOT_MS)), now));
  } catch (e) {
    process.stderr.write(`health: ${e instanceof Error ? e.message : String(e)}\n`);
    return say(["SPARK can't reach its database. Check the project on Neon"]);
  }
}
