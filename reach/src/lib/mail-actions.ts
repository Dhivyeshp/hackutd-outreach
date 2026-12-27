/** What can be done to a conversation in Gmail, and where that leaves it. Used by the server and by the list on screen. */

/** `archive` is anywhere that isn't the inbox, Spam or Trash. */
export type Place = 'inbox' | 'archive' | 'spam' | 'trash';
export interface MailState {
  unread: boolean;
  starred: boolean;
  place: Place;
}

interface Step {
  /** Trash has calls of its own. It comes first, because what is in Trash can't be put in the inbox. */
  bin?: 'trash' | 'untrash';
  add?: string[];
  remove?: string[];
}
export const STEPS = {
  read: { remove: ['UNREAD'] },
  unread: { add: ['UNREAD'] },
  star: { add: ['STARRED'] },
  unstar: { remove: ['STARRED'] },
  archive: { remove: ['INBOX'] },
  inbox: { add: ['INBOX'], remove: ['SPAM'] },
  spam: { add: ['SPAM'], remove: ['INBOX'] },
  unspam: { remove: ['SPAM'] },
  trash: { bin: 'trash' },
  // Three ways out of Trash, because Gmail forgets where a conversation was.
  restore: { bin: 'untrash', add: ['INBOX'], remove: ['SPAM'] },
  untrash: { bin: 'untrash' },
  respam: { bin: 'untrash', add: ['SPAM'], remove: ['INBOX'] },
} as const satisfies Record<string, Step>;
export type Action = keyof typeof STEPS;
export const ACTIONS = Object.keys(STEPS) as [Action, ...Action[]];
export const stepOf = (action: Action): Step => STEPS[action];

const CHANGES: Record<Action, Partial<MailState>> = {
  read: { unread: false },
  unread: { unread: true },
  star: { starred: true },
  unstar: { starred: false },
  archive: { place: 'archive' },
  inbox: { place: 'inbox' },
  spam: { place: 'spam' },
  unspam: { place: 'archive' },
  trash: { place: 'trash' },
  restore: { place: 'inbox' },
  untrash: { place: 'archive' },
  respam: { place: 'spam' },
};
export const changeOf = (action: Action) => CHANGES[action];
export const moves = (action: Action) => !!CHANGES[action].place;

/** Whether this would do anything here. */
export const applies = (action: Action, s: MailState) => Object.entries(CHANGES[action]).some(([k, v]) => s[k as keyof MailState] !== v);

/** How to get a conversation from one place to another, for Undo. */
export function wayBack(from: Place, to: Place): Action {
  if (from === 'trash') return to === 'inbox' ? 'restore' : to === 'spam' ? 'respam' : 'untrash';
  if (to === 'archive') return from === 'spam' ? 'unspam' : 'archive';
  return to;
}

type Labelled = readonly { labelIds?: string[] | null }[];
/** Emails deleted one by one don't count, unless the whole conversation was. */
const keptOf = (messages: Labelled) => messages.filter((m) => !m.labelIds?.includes('TRASH'));

/** Reads it off Gmail's labels. */
export function stateOf(messages: Labelled): MailState {
  const kept = keptOf(messages);
  const has = (label: string) => (kept.length ? kept : messages).some((m) => m.labelIds?.includes(label));
  return { unread: has('UNREAD'), starred: has('STARRED'), place: !kept.length && messages.length ? 'trash' : has('SPAM') ? 'spam' : has('INBOX') ? 'inbox' : 'archive' };
}

/** A label someone made themselves. Gmail's own, like INBOX and CATEGORY_SOCIAL, are all capitals. */
export const OWN_LABEL = /^(?![A-Z_]+$)\w{1,64}$/;
export function labelsOf(messages: Labelled): string[] {
  const kept = keptOf(messages);
  return [...new Set((kept.length ? kept : messages).flatMap((m) => m.labelIds ?? []))].filter((l) => OWN_LABEL.test(l));
}

/** Whether a snoozed conversation stops being snoozed, because someone put it where they want it. */
export const endsSnooze = (action: Action) => CHANGES[action].place === 'inbox' || action === 'archive';

/** Whether a conversation that was just moved still shows in this folder or search. */
export function showsIn(place: Place, box: string, q: string): boolean {
  if (/\bin:(spam|trash|anywhere)\b/i.test(q)) return true;
  if (!q && (box === 'inbox' || box === 'spam' || box === 'trash')) return place === box;
  return place === 'inbox' || place === 'archive';
}

export const MAX_TIDY = 100;
