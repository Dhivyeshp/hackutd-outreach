import { after } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { handle, ok, parseBody } from '@/lib/http';
import { isPushService, pushTo, vapidKeys } from '@/lib/push';

/** The public key a browser needs before it can be notified. */
export const GET = handle(async () => {
  await requireUser();
  return ok({ key: vapidKeys().publicKey });
});

const endpoint = z.string().max(1_000).refine(isPushService, 'This browser uses a notification service SPARK does not know');
const device = z.object({
  endpoint,
  keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{20,30}=*$/) }),
  /** Just turned on, so show one straight away as proof that it works. */
  hello: z.boolean().default(false),
});

/** Turn notifications on for this browser. A browser belongs to whoever signed in on it last. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { endpoint, keys, hello } = await parseBody(req, device);
  const row = { userId: user.id, p256dh: keys.p256dh, auth: keys.auth };
  await prisma.pushDevice.upsert({ where: { endpoint }, update: row, create: { endpoint, ...row } });
  if (hello) after(() => pushTo([user.id], { title: 'Notifications are on', body: "You'll hear about replies, tags and approvals here.", url: '/', tag: 'hello' }));
  return ok({ on: true });
});

export const DELETE = handle(async (req: Request) => {
  const user = await requireUser();
  const { endpoint } = await parseBody(req, z.object({ endpoint: z.string().max(1_000) }));
  await prisma.pushDevice.deleteMany({ where: { endpoint, userId: user.id } });
  return ok({ on: false });
});
