import { z } from 'zod';
import { requireUser, type SessionUser } from '@/lib/auth';
import { withGmail } from '@/lib/conversation';
import { handle, HttpError, ok, parseBody } from '@/lib/http';
import { gmailSignature, MAX_SIGNATURE, setSignature, signatureOf } from '@/lib/signature';

async function fromGmail(user: SessionUser) {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  const s = await withGmail(user, (gmail) => gmailSignature(gmail, user.email));
  if (!s.html) throw new HttpError(404, 'Gmail has no signature for new emails. Pick one in Gmail under Settings, Signature defaults, then try again');
  return s;
}

/** What goes under the emails you write yourself. With ?from=gmail, the one set up there, to look at before keeping it. */
export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  return ok(new URL(req.url).searchParams.get('from') === 'gmail' ? await fromGmail(user) : await signatureOf(user.id));
});

const body = z.union([z.object({ gmail: z.literal(true) }), z.object({ text: z.string().trim().max(MAX_SIGNATURE) })]);
/** Formatting only ever comes from Gmail itself, never from the page. */
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const next = await parseBody(req, body);
  return ok(await setSignature(user.id, 'gmail' in next ? await fromGmail(user) : { text: next.text, html: '' }));
});
