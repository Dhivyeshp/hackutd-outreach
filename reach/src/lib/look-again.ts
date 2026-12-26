import { localHour } from './scheduler';

const QUARTER = 15 * 60_000;
const NIGHT_FROM = 3;
const NIGHT_TO = 8;
const TEAM_ZONE = 'America/Chicago';

const night = (t: number) => {
  const h = localHour(new Date(t), TEAM_ZONE);
  return h >= NIGHT_FROM && h < NIGHT_TO;
};

/**
 * Seconds until a computer with no news should ask again: 0 most of the day, so notifications stay quick, and
 * until 8am from 3am. The desktop app asks every 45 seconds, and its built-in browser answers from memory until then. Neon bills
 * while awake, and one laptop left on would keep it up all night. The first look in the morning brings everything.
 */
export function lookAgainIn(now: Date): number {
  if (!night(now.getTime())) return 0;
  let next = (Math.floor(now.getTime() / QUARTER) + 1) * QUARTER;
  while (night(next)) next += QUARTER;
  return Math.ceil((next - now.getTime()) / 1000);
}
