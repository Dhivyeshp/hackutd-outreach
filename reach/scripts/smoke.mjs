/**
 * Opens the built app the way people do and fails if a page or a basic action breaks.
 * It writes made-up people and contacts, so it refuses any database that isn't on this machine.
 *
 *   npm run build && node scripts/smoke.mjs
 */
import { WEB, checks, startApp } from './throwaway-app.mjs';

const { db, ask, errors, logs, ready, stop } = startApp(3123);
const { check, finish } = checks();
const people = [
  { email: 'boss@smoke.example', name: 'Boss', role: 'ADMIN' },
  { email: 'lead@smoke.example', name: 'Lead', teams: ['SPONSOR'], leads: ['SPONSOR'] },
  { email: 'poc@smoke.example', name: 'Poc', teams: ['SPONSOR'] },
];
for (const p of people) await db.user.upsert({ where: { email: p.email }, update: p, create: p });

const opens = async (path, want, opts) => {
  const r = await ask(path, opts);
  check(`${opts?.as ?? 'signed out'} ${opts?.agent === WEB ? 'in a browser ' : ''}${path}: ${want}`, r.status === want, `was ${r.status} ${r.text.slice(0, 200)}`);
  return r;
};

try {
  await ready();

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
  check('nothing went wrong behind the scenes', !errors().length, `\n${errors().slice(0, 10).join('\n')}`);
} catch (e) {
  check('finished', false, `${e instanceof Error ? e.message : e}\n${logs().slice(-1500)}`);
} finally {
  await stop();
}
finish();
