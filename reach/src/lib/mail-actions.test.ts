import { describe, expect, it } from 'vitest';
import { applies, changeOf, endsSnooze, labelsOf, OWN_LABEL, showsIn, stateOf, stepOf, wayBack, type Place } from './mail-actions';

const PLACES: Place[] = ['inbox', 'archive', 'spam', 'trash'];

describe('stateOf', () => {
  it('reads where a conversation is off its labels', () => {
    expect(stateOf([{ labelIds: ['SENT'] }, { labelIds: ['INBOX', 'UNREAD'] }])).toEqual({ unread: true, starred: false, place: 'inbox' });
    expect(stateOf([{ labelIds: ['SENT', 'STARRED'] }])).toEqual({ unread: false, starred: true, place: 'archive' });
    expect(stateOf([{ labelIds: ['SPAM'] }]).place).toBe('spam');
  });
  it('is only in Trash once all of it is', () => {
    expect(stateOf([{ labelIds: ['TRASH', 'UNREAD'] }, { labelIds: ['INBOX'] }])).toEqual({ unread: false, starred: false, place: 'inbox' });
    expect(stateOf([{ labelIds: ['TRASH', 'UNREAD'] }, { labelIds: ['TRASH'] }])).toEqual({ unread: true, starred: false, place: 'trash' });
  });
});

describe('labelsOf', () => {
  it('lists the labels someone made, not the ones of Gmail itself', () => {
    expect(labelsOf([{ labelIds: ['INBOX', 'Label_2', 'CATEGORY_SOCIAL'] }, { labelIds: ['Label_2', 'Label_7'] }, { labelIds: ['TRASH', 'Label_9'] }, {}])).toEqual(['Label_2', 'Label_7']);
  });
  it('never takes a folder for a label', () => {
    for (const id of ['INBOX', 'TRASH', 'SPAM', 'UNREAD', 'CATEGORY_PROMOTIONS', '', 'a b', '../x']) expect(OWN_LABEL.test(id), id).toBe(false);
  });
});

it('ends a snooze only when it was put somewhere else on purpose', () => {
  expect([endsSnooze('inbox'), endsSnooze('restore'), endsSnooze('archive'), endsSnooze('trash'), endsSnooze('star'), endsSnooze('read')]).toEqual([true, true, true, false, false, false]);
});

describe('wayBack', () => {
  it('always ends where it says', () => {
    for (const from of PLACES) for (const to of PLACES) if (from !== to) expect(changeOf(wayBack(from, to)).place, `${from} to ${to}`).toBe(to);
  });
  it('only leaves Trash by taking it out first', () => {
    for (const to of PLACES.filter((p) => p !== 'trash')) expect(stepOf(wayBack('trash', to)).bin).toBe('untrash');
  });
});

describe('showsIn', () => {
  it('knows which folders lose a conversation', () => {
    expect([showsIn('archive', 'inbox', ''), showsIn('archive', 'all', ''), showsIn('archive', 'starred', '')]).toEqual([false, true, true]);
    expect([showsIn('trash', 'all', ''), showsIn('trash', 'trash', ''), showsIn('inbox', 'spam', '')]).toEqual([false, true, false]);
    // A search looks everywhere but Spam and Trash, unless it asks for them.
    expect([showsIn('archive', 'inbox', 'gold'), showsIn('trash', 'inbox', 'gold'), showsIn('trash', 'inbox', 'in:trash gold')]).toEqual([true, false, true]);
  });
});

it('skips what is already so', () => {
  const s = { unread: false, starred: true, place: 'inbox' as const };
  expect([applies('read', s), applies('unread', s), applies('star', s), applies('archive', s), applies('inbox', s)]).toEqual([false, true, false, true, false]);
});
