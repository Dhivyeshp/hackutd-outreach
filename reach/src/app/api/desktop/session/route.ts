import { z } from 'zod';
import { redeemCode, sessionCookie } from '@/lib/desktop-login';
import { handle, ok, parseBody } from '@/lib/http';

/** In the desktop app: swap the code for a session. */
export const POST = handle(async (req: Request) => {
  const { code, verifier } = await parseBody(req, z.object({ code: z.string().min(1).max(4_000), verifier: z.string().min(43).max(128) }));
  const cookie = await sessionCookie(await redeemCode(code, verifier));
  const res = ok({ signedIn: true });
  res.cookies.set(cookie.name, cookie.value, cookie.options);
  return res;
});
