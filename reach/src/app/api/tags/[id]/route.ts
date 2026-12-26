import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { handle, ok, parseBody } from '@/lib/http';
import { assertEditable, changeLabel, contactsWith, labelColor, labelName } from '@/lib/labels';

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => ok({ contacts: await contactsWith(await requireUser(), (await ctx.params).id) }));

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const user = await requireUser();
  await changeLabel(user, (await ctx.params).id, await parseBody(req, z.object({ name: labelName.optional(), color: labelColor.optional() })));
  return ok({ saved: true });
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  await assertEditable(user, id);
  await prisma.label.delete({ where: { id } });
  return ok({ deleted: true });
});
