const WINDOW_START_HOUR = 8;
const WINDOW_END_HOUR = 19;
/** A day's emails are spread over this many hours, not sent in one burst. Less than the whole day, so a late start still gets through them. */
const SPREAD_HOURS = 8;
export const GAP_MIN_MS = 8_000;
export const GAP_MAX_MS = 16_000;
/** How often each scheduled job runs. Every wake keeps the database up a while, so the free plan sets the pace. */
export const SEND_EVERY_MIN = 15;
export const TRACK_EVERY_MIN = 30;
const TICKS_PER_HOUR = 60 / SEND_EVERY_MIN;
export const DEFAULT_TZ = 'America/Chicago';

export function localHour(now: Date, timeZone: string): number {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  let parts;
  try {
    parts = fmt(timeZone);
  } catch {
    parts = fmt(DEFAULT_TZ);
  }
  return Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
}

/** True between 8:00 and 18:59 in the organizer's local time. */
export function inSendWindow(now: Date, timeZone: string): boolean {
  const h = localHour(now, timeZone);
  return h >= WINDOW_START_HOUR && h < WINDOW_END_HOUR;
}

/** Minutes since the sending day began, or null outside it. The jobs only run then. */
export function minutesIntoDay(now: Date, timeZone = DEFAULT_TZ): number | null {
  if (!inSendWindow(now, timeZone)) return null;
  return (localHour(now, timeZone) - WINDOW_START_HOUR) * 60 + now.getUTCMinutes();
}

const LATE_MIN = 3;
/**
 * Whether a call from the outside scheduler counts. One that comes too often, or at night, is turned away before it wakes the
 * database, so a wrong setting over there can't run up the bill.
 */
export function jobDue(job: 'send' | 'track', now: Date): boolean {
  const m = minutesIntoDay(now);
  return m !== null && m % (job === 'send' ? SEND_EVERY_MIN : TRACK_EVERY_MIN) < LATE_MIN;
}

/** Random 8-16s gap between sends. */
export function gapMs(rand: () => number = Math.random): number {
  return GAP_MIN_MS + Math.floor(rand() * (GAP_MAX_MS - GAP_MIN_MS + 1));
}

export interface BatchInput {
  cap: number;
  remainingDaily: number;
  sentLastHour: number;
  perMinuteRemaining: number;
  queued: number;
}

/** How many emails one organizer may send this tick, with the day's allowance spread over SPREAD_HOURS. */
export function batchSize(i: BatchInput): number {
  if (i.cap <= 0) return 0;
  const hourlyTarget = Math.ceil(i.cap / SPREAD_HOURS);
  const perTick = Math.ceil(hourlyTarget / TICKS_PER_HOUR);
  const n = Math.min(perTick, hourlyTarget - i.sentLastHour, i.remainingDaily, i.perMinuteRemaining, i.queued);
  return Math.max(n, 0);
}

export interface Wish {
  id: string;
  /** How many this person could send this tick on their own. */
  want: number;
  /** What they sent in the last 24 hours. */
  sent: number;
}

/** Splits what the whole team may still send between the people who can send now. One at a time to whoever has sent least, so it evens out over the day. */
export function shareOut(wishes: readonly Wish[], team: { cap: number; sent: number }): Map<string, number> {
  const got = new Map(wishes.map((w) => [w.id, 0]));
  let left = Math.min(team.cap - team.sent, Math.ceil(team.cap / SPREAD_HOURS / TICKS_PER_HOUR));
  const has = (w: Wish) => got.get(w.id)!;
  for (; left > 0; left--) {
    const open = wishes.filter((w) => has(w) < w.want);
    if (!open.length) break;
    const next = open.reduce((a, b) => (b.sent + has(b) < a.sent + has(a) ? b : a));
    got.set(next.id, has(next) + 1);
  }
  return got;
}

/** Delays before each send in a tick; stops once the serverless time budget is used up. */
export function planGaps(count: number, budgetMs: number, rand: () => number = Math.random): number[] {
  const gaps: number[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const g = i === 0 ? 0 : gapMs(rand);
    if (total + g > budgetMs) break;
    total += g;
    gaps.push(g);
  }
  return gaps;
}
