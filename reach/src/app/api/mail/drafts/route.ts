import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { draftKey } from '@/lib/draft-slot';
import { discardBody, discardDraft, draftBody, draftFor, draftsIn, keepDraft } from '@/lib/gmail-drafts';
import { handle, ok, parseBody, parseWith } from '@/lib/http';
import { threadId } from '@/lib/thread-id';

export const maxDuration = 60;

const which = z.union([z.object({ thread: threadId }), z.object({ key: draftKey })]);

/** The drafts in one conversation of your own Gmail, or the one an email you're writing is kept in. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const w = parseWith(which, Object.fromEntries(new URL(req.url).searchParams));
  return ok({ drafts: 'thread' in w ? await draftsIn(user, w.thread) : await draftFor(user, w.key) });
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  return ok(await keepDraft(user, await parseBody(req, draftBody)));
});

export const DELETE = handle(async (req: Request) => {
  const user = await requireUser();
  await discardDraft(user, await parseBody(req, discardBody));
  return ok({ discarded: true });
});
