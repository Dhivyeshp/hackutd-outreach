// Proves SPARK works on the database in DATABASE_URL: reads, a write that is undone, then the built app itself, signed in.
// Leaves nothing behind and sends nothing. Run by move-db.sh; needs `npm run build` first.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { PrismaClient } from '@prisma/client';

const { encode } = createRequire(import.meta.url)('next-auth/jwt');
const PORT = 3987;
const site = `http://localhost:${PORT}`;
const prisma = new PrismaClient({ log: [] });
let server;

const step = async (name, run) => {
  try {
    console.log(`  ok  ${name}${((s) => (s ? `: ${s}` : ''))(await run())}`);
  } catch (e) {
    console.log(`  FAILED  ${name}: ${String(e.message).replace(/postgres(ql)?:\/\/\S+/g, '(hidden)').trim().split('\n').at(-1)}`);
    process.exitCode = 1;
    throw e;
  }
};
const need = (ok, why) => {
  if (!ok) throw new Error(why);
};

try {
  let admin, contacts;
  await step('Reads', async () => {
    contacts = await prisma.contact.count();
    admin = await prisma.user.findFirst({ where: { role: 'ADMIN', disabled: false } });
    need(admin, 'there is no admin account in this database');
    return `${contacts} contacts`;
  });
  await step('Many people at once', async () => {
    await Promise.all(Array.from({ length: 40 }, (_, i) => prisma.contact.findMany({ where: { status: i % 2 ? 'SENT' : 'PENDING' }, take: 5 })));
  });
  await step('Writes', async () => {
    const email = `check-${randomBytes(6).toString('hex')}@spark.invalid`;
    const undo = new Error('undo');
    await prisma
      .$transaction(async (tx) => {
        const c = await tx.contact.create({ data: { email, status: 'SKIPPED', assignedToId: admin.id } });
        await tx.contact.update({ where: { id: c.id }, data: { notes: 'é✓' } });
        need((await tx.contact.findUnique({ where: { email } }))?.notes === 'é✓', 'what was written came back different');
        throw undo;
      })
      .catch((e) => {
        if (e !== undo) throw e;
      });
    need((await prisma.contact.count()) === contacts, 'the test contact was not removed');
    return 'saved, read back, and undone';
  });

  // Its own secret and port, and the staging rule on top, so nothing here can reach a real person.
  const secret = randomBytes(32).toString('hex');
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { env: { ...process.env, NEXTAUTH_URL: site, NEXTAUTH_SECRET: secret, SPARK_ENV: 'staging' }, stdio: 'ignore' });
  let died = false;
  server.on('exit', () => (died = true));
  const get = async (path, cookie) => {
    const res = await fetch(site + path, { headers: cookie ? { cookie } : {}, signal: AbortSignal.timeout(20_000) });
    need(res.ok, `${path} answered ${res.status}`);
    return res;
  };
  await step('SPARK starts', async () => {
    for (let i = 0; ; i++) {
      need(!died && i < 60, 'it did not start. Run npm run build, and check nothing else uses port 3987');
      if (await fetch(site).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 500));
    }
  });
  await step('SPARK shows your contacts to an admin', async () => {
    const cookie = `next-auth.session-token=${await encode({ token: { email: admin.email }, secret })}`;
    let seen = 0;
    for (const kind of ['SPONSOR', 'FACULTY', 'LOGISTICS']) seen += (await (await get(`/api/contacts?kind=${kind}`, cookie)).json()).data.total;
    const want = await prisma.contact.count({ where: { status: { not: 'DUPLICATE' } } });
    need(seen === want, `it shows ${seen} of ${want}`);
    const signedIn = async (c) => !(await (await get('/', c)).text()).includes('Sign in with Google');
    need((await signedIn(cookie)) && !(await signedIn()), 'the inbox did not open');
    return `${seen} contacts and the inbox`;
  });
} catch {
  process.exitCode = 1;
} finally {
  server?.kill();
  await prisma.$disconnect();
}
