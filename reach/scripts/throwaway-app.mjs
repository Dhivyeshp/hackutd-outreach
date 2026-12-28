/** Starts the built app on a throwaway database, for smoke.mjs and pentest.mjs. Refuses any database that isn't on this machine. */
import { spawn } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { encode } from 'next-auth/jwt';

export const APP = 'Mozilla/5.0 (Macintosh) SPARK/1.0.0 Chrome/140.0.0.0 Electron/45.0.0';
export const WEB = 'Mozilla/5.0 (Macintosh) Chrome/140.0.0.0';
export const DOMAIN = 'smoke.example';
export const SECRET = 'smoke-test-only';
export const SESSION = 'next-auth.session-token';

const host = new URL(process.env.DATABASE_URL ?? 'postgres://missing').hostname;
if (!['localhost', '127.0.0.1'].includes(host)) {
  console.error('Set DATABASE_URL to a throwaway database on this machine.');
  process.exit(1);
}

export function startApp(port) {
  const url = `http://localhost:${port}`;
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: 'production',
    DATABASE_URL: process.env.DATABASE_URL,
    DIRECT_URL: process.env.DATABASE_URL,
    NEXTAUTH_URL: url,
    NEXTAUTH_SECRET: SECRET,
    ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    CRON_SECRET: 'smoke-cron',
    GOOGLE_CLIENT_ID: 'none',
    GOOGLE_CLIENT_SECRET: 'none',
    ALLOWED_DOMAIN: DOMAIN,
    ADMIN_EMAIL: `boss@${DOMAIN}`,
  };
  const db = new PrismaClient();
  let log = '';
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { env });
  for (const out of [server.stdout, server.stderr]) out.on('data', (d) => (log += d));

  /** `as` signs in as that person, `cookie` sends exactly that instead. */
  const ask = async (path, { as, cookie, agent = APP, body, method = body ? 'POST' : 'GET', headers = {} } = {}) => {
    const signedIn = as ? `${SESSION}=${await encode({ token: { email: `${as}@${DOMAIN}` }, secret: SECRET })}` : '';
    const res = await fetch(url + path, {
      method,
      redirect: 'manual',
      headers: { 'user-agent': agent, cookie: [signedIn, cookie].filter(Boolean).join('; '), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    return { status: res.status, text, headers: res.headers, json: () => JSON.parse(text).data };
  };
  return {
    db,
    ask,
    logs: () => log,
    errors: () => log.split('\n').filter((l) => /E_INTERNAL|⨯|Error:/.test(l)),
    async ready() {
      for (let i = 0; !(await ask('/').catch(() => null)); i++) {
        if (server.exitCode !== null) break;
        if (i > 60) throw new Error('the app never started');
        await new Promise((r) => setTimeout(r, 500));
      }
      // Something else answering on this port isn't the app that was just built.
      if (server.exitCode !== null) throw new Error('the app stopped right away');
    },
    async stop() {
      server.kill();
      await db.$disconnect();
    },
  };
}

export function checks() {
  let failed = 0;
  return {
    check(name, ok, detail = '') {
      if (!ok) failed++;
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
    },
    finish() {
      console.log(failed ? `\n${failed} failed` : '\nAll good');
      process.exit(failed ? 1 : 0);
    },
  };
}
