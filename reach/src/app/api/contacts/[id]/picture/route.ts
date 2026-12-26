import { requireUser } from '@/lib/auth';
import { pictureQuery, readPicture } from '@/lib/conversation';
import { prisma } from '@/lib/db';
import { HttpError, handle, parseWith } from '@/lib/http';
import { openTo } from '@/lib/roles';

export const maxDuration = 30;

/** A picture inside one of this contact's emails, for anyone who may read the conversation. */
export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const { m, p } = parseWith(pictureQuery, Object.fromEntries(new URL(req.url).searchParams));
  const contact = await prisma.contact.findFirst({ where: { AND: [{ id }, openTo(user)] }, include: { assignedTo: true } });
  if (!contact) throw new HttpError(404, "This contact doesn't exist, or it isn't shared with you");
  return readPicture(contact.assignedTo, contact.gmailThreadId, m, p);
});
