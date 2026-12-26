import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { announceNewMail } from '@/lib/new-mail';
import { handle, ok, parseWith } from '@/lib/http';

export const maxDuration = 30;

/** What happened since the desktop app last looked. The first look only says where to start from. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const after = parseWith(z.iso.datetime().nullable(), new URL(req.url).searchParams.get('after'));
  await announceNewMail(user);
  const notes = after ? await prisma.pushNote.findMany({ where: { userId: user.id, createdAt: { gt: new Date(after) } }, orderBy: { createdAt: 'desc' }, take: 20 }) : [];
  return ok({
    next: notes[0]?.createdAt ?? after ?? new Date(),
    notes: notes.reverse().map((n) => ({ title: n.title, body: n.body, url: n.url, tag: n.tag })),
  });
});
