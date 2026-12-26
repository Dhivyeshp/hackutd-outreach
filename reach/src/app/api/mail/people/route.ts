import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { handle, ok, parseWith } from '@/lib/http';
import { contactsLike, peopleYouKnow } from '@/lib/mail-people';
import { assertAnyTeam } from '@/lib/roles';

export const maxDuration = 30;

/** Who to suggest in To, Cc and Bcc. With `q` SPARK contacts like it, without it teammates and the people in your recent email. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyTeam(user);
  const q = parseWith(z.string().trim().max(100), new URL(req.url).searchParams.get('q') ?? '');
  return ok({ people: q ? await contactsLike(user, q) : await peopleYouKnow(user) });
});
