import { prisma } from './db';
import { projectQuotaExceeded, TEAM_DAILY_CAP } from './limits';

/** Gmail's project quota resets at Pacific midnight, so the counter is keyed by Pacific date. */
const todayKey = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export type PauseCause = 'quota' | 'bounce' | 'gmail' | 'manual';

export const upsertSetting = (key: string, value: string) =>
  prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });

export async function getSetting(key: string): Promise<string | null> {
  return (await prisma.setting.findUnique({ where: { key } }))?.value ?? null;
}

/** Automatic emails everyone together may send in 24 hours. */
export async function teamDailyCap(): Promise<number> {
  const v = await getSetting('teamDailyCap');
  return v === null ? TEAM_DAILY_CAP : Number(v);
}

export async function getGlobalPause(): Promise<{ paused: boolean; reason: string; cause: PauseCause | null }> {
  const rows = await prisma.setting.findMany({ where: { key: { in: ['globalPaused', 'globalPausedReason', 'globalPausedCause'] } } });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    paused: map.get('globalPaused') === 'true',
    reason: map.get('globalPausedReason') ?? '',
    cause: (map.get('globalPausedCause') as PauseCause | undefined) ?? null,
  };
}

export async function setGlobalPause(paused: boolean, reason = '', cause: PauseCause = 'manual'): Promise<void> {
  await prisma.$transaction([
    upsertSetting('globalPaused', String(paused)),
    upsertSetting('globalPausedReason', reason),
    upsertSetting('globalPausedCause', paused ? cause : ''),
  ]);
}

/** Admin resume: bounce counting restarts from now so old bounces cannot instantly re-trip the pause. */
export async function resumeAll(now = new Date()): Promise<void> {
  await prisma.$transaction([
    upsertSetting('globalPaused', 'false'),
    upsertSetting('globalPausedReason', ''),
    upsertSetting('globalPausedCause', ''),
    upsertSetting('bounceBaseline', String(now.getTime())),
  ]);
}

export async function bounceBaseline(): Promise<Date | null> {
  const v = await getSetting('bounceBaseline');
  return v ? new Date(Number(v)) : null;
}

/** When bounce counting restarted for one organizer's faculty or sponsor list (set when they resume it). */
export async function kindBounceBaseline(userId: string, kind: string): Promise<Date | null> {
  const v = await getSetting(`kindBounceSince:${userId}:${kind}`);
  return v ? new Date(Number(v)) : null;
}

export const resetKindBounceBaseline = (userId: string, kind: string, now = new Date()) =>
  upsertSetting(`kindBounceSince:${userId}:${kind}`, String(now.getTime()));

export async function raiseAlert(level: 'warning' | 'critical', message: string): Promise<void> {
  await prisma.alert.create({ data: { level, message } });
}

export async function addQuota(units: number): Promise<void> {
  if (units <= 0) return;
  await prisma.quotaUsage.upsert({
    where: { date: todayKey() },
    update: { units: { increment: units } },
    create: { date: todayKey(), units },
  });
}

export async function quotaToday(): Promise<number> {
  return (await prisma.quotaUsage.findUnique({ where: { date: todayKey() } }))?.units ?? 0;
}

/**
 * Pause everything when estimated project quota is nearly spent; lift a quota-caused pause
 * automatically once the new quota day starts. Returns true while the guard is active.
 */
export async function enforceProjectQuota(): Promise<boolean> {
  const units = await quotaToday();
  const pause = await getGlobalPause();
  if (projectQuotaExceeded(units)) {
    if (!pause.paused) {
      await setGlobalPause(true, `Estimated Gmail quota reached ${units.toLocaleString()} units today`, 'quota');
      await raiseAlert('critical', `Project quota guard tripped at ${units.toLocaleString()} units. Automatic emails are off for everyone.`);
    }
    return true;
  }
  if (pause.paused && pause.cause === 'quota') await setGlobalPause(false);
  return false;
}

/** At most `max` test emails per user per hour (a rolling list of timestamps in Setting). */
export async function allowTestSend(userId: string, now = new Date(), max = 5): Promise<boolean> {
  const key = `testSends:${userId}`;
  const recent = (await getSetting(key))?.split(',').map(Number).filter((t) => now.getTime() - t < 3_600_000) ?? [];
  if (recent.length >= max) return false;
  await upsertSetting(key, [...recent, now.getTime()].join(','));
  return true;
}

export type JobName = 'send' | 'track';
/** Stamped only when the outside scheduler calls in, so a dead scheduler shows up even while people use the app. */
export const recordCronRun = (name: JobName, now = new Date()) => upsertSetting(`cronRun:${name}`, String(now.getTime()));

/** Stamped when a run got to the end, so a job that is called and fails every time shows up too (lib/health.ts). */
export const recordCronOk = (name: JobName, now = new Date()) => upsertSetting(`cronOk:${name}`, String(now.getTime()));

export async function lastCronRun(name: JobName): Promise<Date | null> {
  const v = await getSetting(`cronRun:${name}`);
  return v ? new Date(Number(v)) : null;
}

/** When this person's inbox was last checked for replies and bounces without an error. */
export const recordTracked = (userId: string, now: Date) => upsertSetting(`tracked:${userId}`, String(now.getTime()));

export async function trackedTimes(userIds: string[]): Promise<Map<string, Date>> {
  const rows = await prisma.setting.findMany({ where: { key: { in: userIds.map((id) => `tracked:${id}`) } } });
  return new Map(rows.map((r) => [r.key.slice('tracked:'.length), new Date(Number(r.value))]));
}

/** Lease so overlapping cron calls cannot run two send ticks at once. Returns true if acquired. */
export async function acquireLease(name: string, ttlMs: number, now = Date.now()): Promise<boolean> {
  const rows = await prisma.$queryRaw<{ key: string }[]>`
    INSERT INTO "Setting" ("key", "value") VALUES (${`lease:${name}`}, ${String(now + ttlMs)})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value"
    WHERE ("Setting"."value")::bigint < ${now}::bigint
    RETURNING "key"`;
  return rows.length > 0;
}

export const releaseLease = (name: string) => upsertSetting(`lease:${name}`, '0');
