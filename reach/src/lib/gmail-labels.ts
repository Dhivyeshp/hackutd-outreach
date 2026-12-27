import type { User } from '@prisma/client';
import { withGmail } from './conversation';
import { HttpError } from './http-error';
import { eachThread, withTidy, type Outcome } from './tidy';

/** The labels someone made in their own Gmail. Theirs alone: the team's tags are in labels.ts. */
export interface GmailLabel {
  id: string;
  /** "School/Exams" sits under "School". */
  name: string;
  color: string | null;
  /** What they chose in Gmail's settings: listed in the menu, and shown on emails. */
  inMenu: boolean;
  onMail: boolean;
}
type Raw = { id?: string | null; name?: string | null; type?: string | null; color?: { backgroundColor?: string | null } | null; labelListVisibility?: string | null; messageListVisibility?: string | null };

const tidied = (l: Raw): GmailLabel => ({ id: l.id ?? '', name: l.name ?? '', color: l.color?.backgroundColor ?? null, inMenu: l.labelListVisibility !== 'labelHide', onMail: l.messageListVisibility !== 'hide' });

export async function gmailLabels(user: User): Promise<GmailLabel[]> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  const all = await withGmail(user, (gmail) => gmail.listLabels());
  return all.filter((l) => l.type === 'user').map(tidied);
}

export const makeLabel = async (user: User, name: string): Promise<GmailLabel> => tidied(await withTidy(user, (gmail) => gmail.createLabel(name)));

export const putLabels = (user: User, ids: readonly string[], change: { add: string[]; remove: string[] }): Promise<Outcome> => eachThread(user, ids, (gmail, id) => gmail.modifyThread(id, change));
