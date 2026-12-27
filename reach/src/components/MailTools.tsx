'use client';

import { signIn } from 'next-auth/react';
import { applies, endsSnooze, moves, type Action, type Place } from '@/lib/mail-actions';
import { tidy, untidy, type Held } from '@/lib/mailbox';
import { hush, say } from '@/lib/outbox';
import { loadSnoozed, snoozeAgain, wakeUp } from '@/lib/snoozed';
import { ApiError } from '@/lib/client-api';
import { Glyph, type Icon } from './Glyph';
import { useKind } from './KindContext';
import { plural } from './ui';

export interface Button {
  label: string;
  icon: Icon;
  k?: string;
}
export interface Tool extends Button {
  action: Action;
}
export const SNOOZE: Button = { label: 'Snooze', icon: 'snooze', k: 'H' };
export const LABEL: Button = { label: 'Label', icon: 'label', k: 'V' };
const TOOLS = {
  archive: { action: 'archive', label: 'Archive', icon: 'archive', k: 'E' },
  spam: { action: 'spam', label: 'Report spam', icon: 'spam', k: '!' },
  trash: { action: 'trash', label: 'Delete', icon: 'trash', k: '#' },
  notSpam: { action: 'inbox', label: 'Not spam', icon: 'inbox' },
  inbox: { action: 'inbox', label: 'Move to inbox', icon: 'inbox' },
  restore: { action: 'restore', label: 'Move to inbox', icon: 'inbox' },
  read: { action: 'read', label: 'Mark as read', icon: 'read' },
  unread: { action: 'unread', label: 'Mark as unread', icon: 'unread', k: 'U' },
} satisfies Record<string, Tool>;

const MOVING: Record<Place, Tool[]> = {
  inbox: [TOOLS.archive, TOOLS.spam, TOOLS.trash],
  archive: [TOOLS.inbox, TOOLS.spam, TOOLS.trash],
  spam: [TOOLS.notSpam, TOOLS.trash],
  trash: [TOOLS.restore],
};
/**
 * What can be done to these, in Gmail's order. Your own sent mail isn't spam and doesn't belong in the inbox. A draft
 * can't be deleted from here, because the whole conversation it answers would go with it.
 */
export function toolsFor(items: readonly Held[], box = ''): Tool[] {
  const has = new Set(items.map((i) => i.place));
  const moving = box === 'drafts' ? [] : (['inbox', 'archive', 'spam', 'trash'] as const).filter((p) => has.has(p)).flatMap((p) => MOVING[p]);
  const order = [TOOLS.archive, TOOLS.notSpam, TOOLS.inbox, TOOLS.restore, TOOLS.spam, TOOLS.trash].filter((t) => moving.includes(t) && !(box === 'sent' && (t === TOOLS.inbox || t === TOOLS.spam)));
  // The key does whichever of the two is on offer, and U means unread when both are.
  const both = items.some((i) => i.unread) && items.some((i) => !i.unread);
  return [...order, ...(items.some((i) => i.unread) ? [both ? TOOLS.read : { ...TOOLS.read, k: 'U' }] : []), ...(items.some((i) => !i.unread) ? [TOOLS.unread] : [])];
}
/** Only the ones a button is about: Archive with one archived email ticked leaves that one alone. */
const meant = (action: Action, items: readonly Held[]) =>
  items.filter((i) => applies(action, i) && (action === 'restore' ? i.place === 'trash' : action === 'archive' ? i.place === 'inbox' : i.place !== 'trash' || !moves(action)));

const DONE: Partial<Record<Action, string>> = { archive: 'archived', trash: 'moved to Trash', spam: 'reported as spam', inbox: 'moved to the inbox', restore: 'moved to the inbox' };

const connect = () =>
  say('Connect Gmail once more to archive, delete, star, label, snooze and mark as read from here.', { offer: { label: 'Connect Gmail', run: () => void signIn('gmail') } });

/** Asked before anything that changes your own Gmail. Says why when it can't. */
export function useMayTidy() {
  const { user } = useKind();
  return () => {
    if (!user.viewed && !user.canTidy) connect();
    return !user.viewed && user.canTidy;
  };
}
/** Says so when it didn't work. False then. */
export async function attempt(work: Promise<unknown>, { quiet = false, not = "Gmail didn't take that, so it was put back." } = {}): Promise<boolean> {
  try {
    await work;
    return true;
  } catch (e) {
    if (quiet) return false;
    if (e instanceof ApiError && e.code === 'E_GMAIL_SCOPE') connect();
    else say(`${not} ${(e as Error).message}`, { tone: 'red' });
    return false;
  }
}

/** Does something to conversations in your own Gmail, and says so when they leave the list. False when it didn't happen. */
export function useTidy() {
  const { canTidy } = useKind().user;
  const may = useMayTidy();
  return async (action: Action, held: readonly Held[], quiet = false): Promise<boolean> => {
    if (quiet ? !canTidy : !may()) return false;
    const items = meant(action, held).map(({ id, place, unread, starred }) => ({ id, place, unread, starred }));
    if (!items.length) return true;
    const naps = endsSnooze(action) ? wakeUp(items.map((i) => i.id)) : [];
    const work = attempt(tidy(action, items), { quiet });
    if (naps.length) void work.then(loadSnoozed);
    if (DONE[action]) {
      const undo = () => {
        hush();
        void attempt(untidy(action, items).then(() => snoozeAgain(naps)));
      };
      say(`${items.length === 1 ? 'Conversation' : plural(items.length, 'conversation')} ${DONE[action]}.`, { undo });
    }
    return work;
  };
}

/** Not what is in Spam or Trash. Sent and archived mail can be, to have it turn up again. */
export const snoozable = <T extends Held>(items: readonly T[]) => items.filter((i) => i.place === 'inbox' || i.place === 'archive');

/** The same buttons for one open conversation, with its star. `noKeys` leaves out the hint for a key that means something else there. */
export function MailTools({ state, box, except = [], noKeys = [], run, snooze, label }: { state: Held; box?: string; except?: Action[]; noKeys?: (Action | 'snooze')[]; run: (action: Action) => void; snooze: () => void; label: () => void }) {
  return (
    <span role="group" aria-label="Email actions" className="flex items-center">
      {toolsFor([state], box).filter((t) => !except.includes(t.action)).map((t) => <ToolButton key={t.label} tool={t} hint={t.action !== 'unread' && !noKeys.includes(t.action)} run={() => run(t.action)} />)}
      {snoozable([state]).length > 0 && <ToolButton tool={SNOOZE} hint={!noKeys.includes('snooze')} run={snooze} />}
      <ToolButton tool={LABEL} run={label} />
      <StarButton on={state.starred} onClick={() => run(state.starred ? 'unstar' : 'star')} />
    </span>
  );
}
export function ToolButton({ tool, run, hint = true, className = 'size-9' }: { tool: Button; run: () => void; hint?: boolean; className?: string }) {
  return <button type="button" aria-label={tool.label} title={hint && tool.k ? `${tool.label} (${tool.k})` : tool.label} onClick={run} className={`grid shrink-0 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.07] hover:text-ink ${className}`}><Glyph name={tool.icon} /></button>;
}
export function StarButton({ on, onClick, what, className = 'size-9' }: { on: boolean; onClick: () => void; what?: string; className?: string }) {
  return <button type="button" aria-label={what ? `Star ${what}` : 'Star'} aria-pressed={on} title={on ? 'Remove the star (S)' : 'Star (S)'} onClick={onClick} className={`grid shrink-0 place-items-center rounded-full hover:bg-black/[0.07] ${on ? 'text-[#f4b400]' : 'text-[#8a8a92] hover:text-ink'} ${className}`}><Glyph name="star" solid={on} /></button>;
}
/** A tick box with room around it for a finger. Shift reaches back to the last one ticked. */
export function Tick({ on, label, onClick, className = '' }: { on: boolean | 'mixed'; label: string; onClick: (shift: boolean) => void; className?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={(e) => onClick(e.shiftKey)} className={`grid size-8 shrink-0 place-items-center rounded-full hover:bg-black/[0.07] ${className}`}>
      <span className={`grid size-[17px] place-items-center rounded-[3px] border-[1.8px] [&_svg]:size-3.5 [&_svg]:stroke-[3] ${on ? 'border-ink bg-ink text-white' : 'border-[#8a8a92] bg-white'}`}>{on === 'mixed' ? <span className="h-0.5 w-2 bg-white" /> : on && <Glyph name="approve" />}</span>
    </button>
  );
}
