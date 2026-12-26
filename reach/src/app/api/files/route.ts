import { requireUser } from '@/lib/auth';
import { saveFile } from '@/lib/chat-files';
import { handle, ok } from '@/lib/http';
import { assertAnyTeam } from '@/lib/roles';

export const maxDuration = 30;

/** Upload one file for a team chat or an email. It goes on the message when that is posted or sent. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  return ok(await saveFile(user, new URL(req.url).searchParams.get('name') ?? '', req), { status: 201 });
});
