/**
 * Opens the built app the way people do and fails if a page or a basic action breaks.
 * It writes made-up people and contacts, so it refuses any database that isn't on this machine.
 *
 *   npm run build && node scripts/smoke.mjs
 */
import { spawn } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { encode } from 'next-auth/jwt';

const PORT = 3123;
const URL_BASE = `http://localhost:${PORT}`;
const APP = 'Mozilla/5.0 (Macintosh) SPARK/1.0.0 Chrome/140.0.0.0 Electron/45.0.0';
const WEB = 'Mozilla/5.0 (Macintosh) Chrome/140.0.0.0';

const host = new URL(process.env.DATABASE_URL ?? 'postgres://missing').hostname;
if (!['localhost', '127.0.0.1'].includes(host)) {
  console.error('Set DATABASE_URL to a throwaway database on this machine.');
  process.exit(1);
}

const secret = 'smoke-test-only';
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NODE_ENV: 'production',
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_URL: process.env.DATABASE_URL,
  NEXTAUTH_URL: URL_BASE,
  NEXTAUTH_SECRET: secret,
  ENCRYPTION_KEY: '0'.repeat(64),
  CRON_SECRET: 'smoke-cron',
  GOOGLE_CLIENT_ID: 'none',
  GOOGLE_CLIENT_SECRET: 'none',
  ALLOWED_DOMAIN: 'smoke.example',
  ADMIN_EMAIL: 'boss@smoke.example',
};

const db = new PrismaClient();
const people = [
  { email: 'boss@smoke.example', name: 'Boss', role: 'ADMIN' },
  { email: 'lead@smoke.example', name: 'Lead', teams: ['SPONSOR'], leads: ['SPONSOR'] },
  { email: 'poc@smoke.example', name: 'Poc', teams: ['SPONSOR'] },
];
for (const p of people) await db.user.upsert({ where: { email: p.email }, update: p, create: p });

let log = '';
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { env });
for (const out of [server.stdout, server.stderr]) out.on('data', (d) => (log += d));

const ask = async (path, { as, agent = APP, body, headers = {} } = {}) => {
  const cookie = as ? `next-auth.session-token=${await encode({ token: { email: `${as}@smoke.example` }, secret })}` : '';
  const res = await fetch(URL_BASE + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'manual',
    headers: { 'user-agent': agent, cookie, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text).data };
};

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
};
const opens = async (path, want, opts) => {
  const r = await ask(path, opts);
  check(`${opts?.as ?? 'signed out'} ${opts?.agent === WEB ? 'in a browser ' : ''}${path}: ${want}`, r.status === want, `was ${r.status} ${r.text.slice(0, 200)}`);
  return r;
};

try {
  for (let i = 0; ; i++) {
    if (await ask('/').catch(() => null)) break;
    if (i > 60) throw new Error('the app never started');
    await new Promise((r) => setTimeout(r, 500));
  }

  for (const path of ['/', '/download']) await opens(path, 200, { agent: WEB });
  await opens('/api/contacts', 403, { agent: WEB, as: 'boss' });
  await opens('/api/contacts', 401);
  await opens('/api/cron/send?wait=1', 401);
  for (const job of ['send', 'track']) await opens(`/api/cron/${job}?wait=1`, 200, { headers: { authorization: 'Bearer smoke-cron' } });

  for (const path of ['/', '/contacts', '/todo', '/review', '/activity', '/admin', '/admin/approvals', '/admin/template', '/admin/organizers', '/admin/import']) await opens(path, 200, { as: 'boss' });
  for (const path of ['/', '/contacts', '/todo', '/activity']) await opens(path, 200, { as: 'poc' });
  await opens('/api/contacts?kind=FACULTY', 403, { as: 'lead' });
  await opens('/api/admin/organizers', 403, { as: 'poc' });

  const sheet = { kind: 'SPONSOR', sheet: 'Smoke', csv: 'Company,Email\nAcme,hi@acme.example', mapping: { email: 'Email', company: 'Company' } };
  await opens('/api/admin/contacts/import', 403, { as: 'poc', body: sheet });
  const { sheetId } = (await opens('/api/admin/contacts/import', 200, { as: 'lead', body: sheet })).json();
  const { rows, sheets } = (await opens(`/api/contacts?kind=SPONSOR&sheet=${sheetId}`, 200, { as: 'lead' })).json();
  check('an imported sheet shows its contacts', rows.length === 1 && rows[0].company === 'Acme' && sheets.some((s) => s.name === 'Smoke'), JSON.stringify({ rows, sheets }));
  await opens(`/c/${rows[0]?.id}`, 200, { as: 'lead' });

  // A page can answer 200 and still have failed on the way.
  const errors = log.split('\n').filter((l) => /E_INTERNAL|⨯|Error:/.test(l));
  check('nothing went wrong behind the scenes', !errors.length, `\n${errors.slice(0, 10).join('\n')}`);
} catch (e) {
  check('finished', false, `${e instanceof Error ? e.message : e}\n${log.slice(-1500)}`);
} finally {
  server.kill();
  await db.$disconnect();
}
console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
