import { isStaging } from './staging';

/** Electron, which the SPARK app runs in, always puts its name in the user agent. */
const isApp = (agent: string | null): boolean => /\bElectron\//.test(agent ?? '');

/**
 * True when this request comes from a browser and the inbox belongs in the app. It keeps the team in one place; it is not
 * what protects the data, because a user agent can be faked. Signing in is. Off in development and on staging, which the
 * installed app never opens, and with SPARK_BROWSER=on.
 */
export const needsApp = (agent: string | null, env: Record<string, string | undefined> = process.env): boolean =>
  env.NODE_ENV === 'production' && env.SPARK_BROWSER !== 'on' && !isStaging(env) && !isApp(agent);

/** What a browser still gets: the front page, the download, signing in for the app, the scheduled jobs and whether they work. */
const OPEN = [/^\/$/, /^\/download$/, /^\/desktop\//, /^\/api\/(auth|desktop|cron)\//, /^\/api\/health$/];
export const openToBrowsers = (path: string): boolean => OPEN.some((p) => p.test(path));
