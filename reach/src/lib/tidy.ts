import type { User } from '@prisma/client';
import { withGmail } from './conversation';
import { GmailError, type GmailClient } from './gmail';
import { mayTidy, noteScope } from './gmail-scope';
import { HttpError } from './http-error';
import { stepOf, type Action } from './mail-actions';

/** Changing someone's own Gmail for them: read, star, archive, spam, Trash and labels. Nothing is ever deleted for good. */

/** At once: quick, without running into Gmail's limit per second. */
const AT_ONCE = 5;
const notAllowed = () => new HttpError(409, "SPARK can't change your Gmail yet. Connect it once more to allow it", 'E_GMAIL_SCOPE');
const lacksScope = (e: unknown) => e instanceof GmailError && /insufficient.*(permission|scope)/i.test(e.message);

/** Like `withGmail`, for changing things: only for someone who agreed to that. */
export async function withTidy<T>(user: User, work: (gmail: GmailClient) => Promise<T>): Promise<T> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  if (!(await mayTidy(user.id))) throw notAllowed();
  return withGmail(user, async (gmail) => {
    try {
      return await work(gmail);
    } catch (e) {
      if (!lacksScope(e)) throw e;
      await noteScope(user.id, '');
      throw notAllowed();
    }
  });
}

export interface Outcome {
  failed: string[];
  why: string | null;
}
/** Does something to each conversation, and says which ones Gmail wouldn't. */
export const eachThread = (user: User, ids: readonly string[], change: (gmail: GmailClient, id: string) => Promise<void>): Promise<Outcome> =>
  withTidy(user, async (gmail) => {
    const left = [...new Set(ids)];
    const all = left.length;
    const failed: string[] = [];
    let first: unknown;
    const work = async () => {
      for (let id = left.shift(); id; id = left.shift()) {
        try {
          await change(gmail, id);
        } catch (e) {
          failed.push(id);
          first ??= e;
          // One missing conversation says nothing about the rest. Anything else would stop them all.
          if (!(e instanceof GmailError) || e.kind !== 'other' || lacksScope(e)) failed.push(...left.splice(0));
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    if (first && (lacksScope(first) || failed.length === all)) throw first;
    return { failed, why: first ? (first as Error).message : null };
  });

export function tidy(user: User, action: Action, ids: readonly string[]): Promise<Outcome> {
  const { bin, add, remove } = stepOf(action);
  return eachThread(user, ids, async (gmail, id) => {
    if (bin) await gmail.binThread(id, bin);
    if (add || remove) await gmail.modifyThread(id, { add, remove });
  });
}
