import { localHour } from './scheduler';

/** Everyone's app looks at the same quarter hours as the crons, so the database wakes once for all of them and sleeps in between. */
const EVERY_MIN = 15;
const NIGHT_FROM = 23;
const NIGHT_TO = 7;
const TEAM_ZONE = 'America/Chicago';

/**
 * Seconds until a computer with no news should ask again. The desktop app asks every 45 seconds, and its built-in
 * browser answers from memory until then. Neon bills while awake and needs five quiet minutes to sleep.
 */
export function lookAgainIn(now: Date): number {
  const step = EVERY_MIN * 60_000;
  let next = (Math.floor(now.getTime() / step) + 1) * step;
  const night = (t: number) => {
    const h = localHour(new Date(t), TEAM_ZONE);
    return h >= NIGHT_FROM || h < NIGHT_TO;
  };
  // Nothing is lost overnight: the first look in the morning brings it all.
  if (night(now.getTime())) while (night(next)) next += step;
  return Math.ceil((next - now.getTime()) / 1000);
}
