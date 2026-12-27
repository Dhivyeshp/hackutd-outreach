import type { User } from '@prisma/client';
import { withGmail } from './conversation';
import { GmailError } from './gmail';
import { mayTidy, noteScope } from './gmail-scope';
import { HttpError } from './http-error';
import { stepOf, type Action } from './mail-actions';

/** Changing someone's own Gmail for them: read, star, archive, spam and Trash. Nothing is ever deleted for good. */

/** At once: quick, without running into Gmail's limit per second. */
const AT_ONCE = 5;
const notAllowed = () => new HttpError(409, "SPARK can't change your Gmail yet. Connect it once more to allow it", 'E_GMAIL_SCOPE');
const lacksScope = (e: unknown) => e instanceof GmailError && /insufficient.*(permission|scope)/i.test(e.message);

/** Does it to each conversation, and says which ones Gmail wouldn't. */
export async function tidy(user: User, action: Action, ids: readonly string[]): Promise<{ failed: string[]; why: string | null }> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  if (!(await mayTidy(user.id))) throw notAllowed();
  const { bin, add, remove } = stepOf(action);
  return withGmail(user, async (gmail) => {
    const left = [...new Set(ids)];
    const all = left.length;
    const failed: string[] = [];
    let first: unknown;
    const work = async () => {
      for (let id = left.shift(); id; id = left.shift()) {
        try {
          if (bin) await gmail.binThread(id, bin);
          if (add || remove) await gmail.modifyThread(id, { add, remove });
        } catch (e) {
          failed.push(id);
          first ??= e;
          // One missing conversation says nothing about the rest. Anything else would stop them all.
          if (!(e instanceof GmailError) || e.kind !== 'other' || lacksScope(e)) failed.push(...left.splice(0));
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    if (lacksScope(first)) {
      await noteScope(user.id, '');
      throw notAllowed();
    }
    if (failed.length === all) throw first;
    return { failed, why: first ? (first as Error).message : null };
  });
}
