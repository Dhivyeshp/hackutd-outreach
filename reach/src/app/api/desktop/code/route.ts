import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { APP_LINK, CHALLENGE, makeCode } from '@/lib/desktop-login';
import { handle, ok, parseBody } from '@/lib/http';

/** In the browser, signed in: hand the sign-in over to the desktop app that asked. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { challenge } = await parseBody(req, z.object({ challenge: z.string().regex(CHALLENGE) }));
  return ok({ link: `${APP_LINK}?code=${encodeURIComponent(await makeCode(user.email, challenge))}` });
});
