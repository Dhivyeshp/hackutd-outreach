import { z } from 'zod';
import { autoKindSchema } from '@/lib/kind-schema';
import { requireUser } from '@/lib/auth';
import { sendTestEmail, setKindPaused } from '@/lib/engine';
import { GmailError } from '@/lib/gmail';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { assertSeen } from '@/lib/resume';
import { assertTeam } from '@/lib/roles';

export const maxDuration = 60;

const schema = z.object({
  action: z.enum(['test', 'pause', 'resume']),
  kind: autoKindSchema.default('FACULTY'),
  seen: z.number().int().min(0).optional(),
});

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { action, kind, seen } = await parseBody(req, schema);
  assertTeam(user, kind);

  // Pause and resume apply to one kind only, so pausing sponsors leaves faculty sending and the reverse.
  if (action === 'pause' || action === 'resume') {
    if (action === 'resume') await assertSeen({ scope: 'person', id: user.id, kind }, seen);
    await setKindPaused(user, kind, action === 'pause');
    return ok({ kind, paused: action === 'pause' });
  }
  if (!user.gmailConnected) throw new HttpError(400, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');

  try {
    await sendTestEmail(user, kind);
  } catch (err) {
    if (err instanceof GmailError) throw new HttpError(err.kind === 'rate_limit' ? 429 : 502, err.message, `E_GMAIL_${err.kind.toUpperCase()}`);
    throw err;
  }
  return ok({ sentTo: user.email });
});
