import { cookies } from 'next/headers';
import { z } from 'zod';
import { accessOf } from '@/lib/access';
import { requireSelf } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { VIEW_COOKIE } from '@/lib/view-as';

async function requireSuper() {
  const me = await requireSelf();
  if (me.role !== 'ADMIN') throw new HttpError(403, 'Only a super admin can do this');
  return me;
}

/** Everyone a super admin can look at SPARK as. Other super admins see the same as they do. */
export const GET = handle(async () => {
  await requireSuper();
  const people = await prisma.user.findMany({ where: { disabled: false, role: 'ORGANIZER' }, orderBy: { name: 'asc' } });
  return ok({ people: people.flatMap((u) => { const access = accessOf(u); return access ? [{ id: u.id, name: u.name || u.email, email: u.email, access: access.label, leads: u.leads.length > 0 }] : []; }) });
});

/** Start looking at SPARK as someone. */
export const POST = handle(async (req: Request) => {
  await requireSuper();
  const { id } = await parseBody(req, z.object({ id: z.string().min(1).max(64) }));
  if (!(await prisma.user.findFirst({ where: { id, disabled: false, role: 'ORGANIZER' }, select: { id: true } }))) throw new HttpError(404, "This person can't be viewed");
  (await cookies()).set(VIEW_COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && new URL(req.url).protocol === 'https:', path: '/' });
  return ok({ viewing: true });
});

/** Back to being yourself. Open to anyone, so nobody gets stuck. */
export const DELETE = handle(async () => {
  (await cookies()).delete(VIEW_COOKIE);
  return ok({ viewing: false });
});
