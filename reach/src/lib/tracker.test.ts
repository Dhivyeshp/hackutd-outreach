import type { User } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { GmailClient } from './gmail';
import { isTeammate, lookBackTo, openThread } from './tracker';

vi.mock('./db', () => {
  const none = async () => ({ count: 0 });
  return { prisma: { processedMessage: { findMany: async () => [], upsert: none }, contact: { updateMany: none } } };
});

const day = 86_400_000;
const now = new Date('2026-12-26T12:00:00Z');
const ago = (d: number) => new Date(now.getTime() - d * day);
const from = (value: string) => ({ payload: { headers: [{ name: 'From', value }] } });

describe('lookBackTo', () => {
  it('reads two weeks when it looked recently', () => {
    expect(lookBackTo([{ sentAt: ago(100), lastCheckedAt: ago(0.02) }], now)).toEqual(ago(14));
  });
  it('goes back to the last look after a gap, with a day to spare', () => {
    expect(lookBackTo([{ sentAt: ago(78), lastCheckedAt: ago(65) }, { sentAt: ago(78), lastCheckedAt: ago(59) }], now)).toEqual(ago(66));
  });
  it('goes back to the send when it never looked, and never further than nine months', () => {
    expect(lookBackTo([{ sentAt: ago(30), lastCheckedAt: null }], now)).toEqual(ago(31));
    expect(lookBackTo([{ sentAt: ago(900), lastCheckedAt: null }], now)).toEqual(ago(270));
  });
});

describe('isTeammate', () => {
  it('knows a colleague from the company', () => {
    expect(isTeammate(from('Sam Reyes <Sam@acmutd.co>'), 'hi@atlas.example')).toBe(true);
    expect(isTeammate(from('Dana <dana@atlas.example>'), 'hi@atlas.example')).toBe(false);
    expect(isTeammate(from('x@notacmutd.co'), 'hi@atlas.example')).toBe(false);
  });
  it('still counts a reply when the contact is one of us, as in a test', () => {
    expect(isTeammate(from('sam@acmutd.co'), 'sam@acmutd.co')).toBe(false);
  });
});

describe('openThread', () => {
  const open = (...labels: string[][]) => {
    const messages = labels.map((labelIds, i) => ({ id: `m${i}`, labelIds, ...from('Dana <dana@atlas.example>') }));
    return openThread({ id: 'kim', email: 'kim@acmutd.co' } as User, { id: 'c', email: 'dana@atlas.example', gmailThreadId: 't' }, { getThread: async () => messages } as unknown as GmailClient).then((r) => r.map((m) => m.id));
  };
  it('leaves out drafts and emails that were deleted one by one', async () => {
    expect(await open(['INBOX'], ['TRASH'], ['DRAFT'])).toEqual(['m0']);
  });
  it('still reads a conversation that was archived or deleted as a whole', async () => {
    expect(await open([], [])).toEqual(['m0', 'm1']);
    expect(await open(['TRASH'], ['TRASH'], ['DRAFT'])).toEqual(['m0', 'm1']);
  });
});
