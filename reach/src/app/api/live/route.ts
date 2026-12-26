import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { admit, parseChannel } from '@/lib/live';
import { sharedChat } from '@/lib/mail-chat';
import { openTo } from '@/lib/roles';

const schema = z.object({ socketId: z.string().regex(/^\d+\.\d+$/).max(64), channel: z.string().max(100) });

/** Let someone into a chat's live channel, if they may open that chat. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { socketId, channel } = await parseBody(req, schema);
  const chat = parseChannel(channel);
  if (!chat) throw new HttpError(404, 'No such chat');
  if (chat.kind === 'mail') await sharedChat(user, chat.id);
  else if (!(await prisma.contact.findFirst({ where: { AND: [{ id: chat.id }, openTo(user)] }, select: { id: true } }))) throw new HttpError(404, "This contact doesn't exist, or it isn't shared with you");
  const pass = admit(user, socketId, channel);
  if (!pass) throw new HttpError(404, 'Live chat is off');
  return ok(pass);
});
