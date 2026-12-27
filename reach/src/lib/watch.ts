import { z } from 'zod';
import { decryptSecret, encryptSecret } from './crypto';
import { DEFAULT_TZ, minutesIntoDay, SEND_EVERY_MIN } from './scheduler';

/**
 * The desktop app asks for news all day, and Neon bills for every minute it is awake. So the app carries this: enough to ask
 * Gmail without the database. Sealed with ENCRYPTION_KEY, in a cookie no page can read, and only good together with a sign-in.
 */
export interface Watch {
  user: string;
  email: string;
  /** Their Gmail key as the database has it, encrypted once more here. Null when Gmail isn't connected. */
  gmail: string | null;
  /** Where in the mailbox the last look ended. */
  seen: string | null;
  /** When the database was last asked, in milliseconds. */
  asked: number;
  /** Conversations announced lately and when, so the reply check doesn't announce them again. */
  told: [thread: string, at: number][];
}
const shape = z.object({ user: z.string(), email: z.string(), gmail: z.string().nullable(), seen: z.string().nullable(), asked: z.number(), told: z.array(z.tuple([z.string(), z.number()])) });

export const WATCH_COOKIE = 'spark.watch';

const DAY = 86_400_000;
/** A cookie holds 4 KB. */
const MOST_TOLD = 40;

export const sealWatch = (w: Watch) => encryptSecret(JSON.stringify(w));
/** Null for anyone but the person signed in, and for anything damaged or from an older key. */
export function openWatch(value: string | undefined, email: string): Watch | null {
  if (!value) return null;
  try {
    const w = shape.parse(JSON.parse(decryptSecret(value)));
    return w.email === email ? w : null;
  } catch {
    return null;
  }
}

export const remember = (told: Watch['told'], threads: readonly string[], now: number): Watch['told'] =>
  [...told.filter(([t, at]) => now - at < DAY && !threads.includes(t)), ...[...new Set(threads)].map((t): [string, number] => [t, now])].slice(-MOST_TOLD);

const slot = (t: number) => Math.floor(t / (SEND_EVERY_MIN * 60_000));

/**
 * Whether to ask the database too: when Pusher said so, when the send job has just woken it anyway, and once a day whatever
 * happens, so someone who was removed doesn't keep a working pass.
 */
export function askDatabase(asked: number, news: number, now: Date): boolean {
  const t = now.getTime();
  if (news > asked && news <= t + 60_000) return true;
  if (t - asked > DAY || asked > t + 60_000) return true;
  return minutesIntoDay(now, DEFAULT_TZ) !== null && slot(t) > slot(asked);
}
