import type { User } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GmailError } from './gmail';
import { HttpError } from './http-error';
import { forget, MOST, napsOf, snooze, stillAway, wakeDue } from './snooze';

type Thread = { messages: { labelIds: string[]; internalDate: string }[] };
const { rows, users, mail, broken, told, gmail, prisma } = vi.hoisted(() => {
  const rows = new Map<string, string>();
  const users: { id: string; disabled: boolean }[] = [];
  const mail = new Map<string, Thread>();
  const tick = () => new Promise((r) => setTimeout(r));
  const prisma = {
    setting: {
      findMany: vi.fn(async ({ where }: { where: { key: { startsWith: string } } }) => [...rows].filter(([key]) => key.startsWith(where.key.startsWith)).map(([key, value]) => ({ key, value }))),
      createMany: async ({ data: [d] }: { data: { key: string; value: string }[] }) => (await tick(), rows.has(d.key) ? { count: 0 } : (rows.set(d.key, d.value), { count: 1 })),
      updateMany: async ({ where, data }: { where: { key: string; value: string }; data: { value: string } }) => (await tick(), rows.get(where.key) === where.value ? (rows.set(where.key, data.value), { count: 1 }) : { count: 0 }),
      deleteMany: async ({ where }: { where: { key: string | { in: string[] }; value?: string } }) => {
        await tick();
        if (typeof where.key !== 'string') return where.key.in.forEach((k) => rows.delete(k));
        return { count: rows.get(where.key) === where.value && rows.delete(where.key) ? 1 : 0 };
      },
    },
    user: { findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => users.filter((u) => where.id.in.includes(u.id) && !u.disabled)) },
  };
  const gmail = { getThreadHeaders: vi.fn(), modifyThread: vi.fn() };
  return { rows, users, mail, broken: new Map<string, Error>(), told: [] as { to: string; title: string }[], gmail, prisma };
});
vi.mock('./db', () => ({ prisma }));
vi.mock('./settings', () => ({ getSetting: async (k: string) => rows.get(k) ?? null, upsertSetting: vi.fn() }));
vi.mock('./gmail-scope', () => ({ mayTidy: async () => true, noteScope: vi.fn() }));
vi.mock('./push', () => ({ pushTo: async ([to]: string[], p: { title: string }) => void told.push({ to, title: p.title }) }));
vi.mock('./conversation', () => ({
  withGmail: async (u: User, work: (g: typeof gmail) => unknown) => {
    if (broken.has(u.id)) throw broken.get(u.id);
    return work(gmail);
  },
}));

const person = (id: string) => ({ id, disabled: false, gmailConnected: true, encryptedRefreshToken: 'x', timezone: 'America/Chicago' }) as User;
const kim = person('kim');
const sam = person('sam');
/** A Tuesday, 10am Central. */
const NOW = new Date('2026-12-29T16:00:00Z');
const NOON = new Date('2026-12-29T18:00:00Z');
const thread = (labels: string[], at = '2026-12-28T12:00:00Z') => ({ labelIds: labels, internalDate: String(Date.parse(at)) });
const labels = (id: string) => mail.get(id)!.messages.map((m) => m.labelIds.toSorted().join());

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  rows.clear();
  mail.clear();
  broken.clear();
  told.length = 0;
  users.splice(0, users.length, kim, sam);
  prisma.user.findMany.mockClear();
  for (const id of ['a', 'b', 'c']) mail.set(id, { messages: [thread(['INBOX'])] });
  gmail.getThreadHeaders.mockReset().mockImplementation(async (id: string) => {
    if (!mail.has(id)) throw new GmailError('other', 'Requested entity was not found.');
    return mail.get(id);
  });
  gmail.modifyThread.mockReset().mockImplementation(async (id: string, { add = [], remove = [] }: { add?: string[]; remove?: string[] }) => {
    for (const m of mail.get(id)!.messages) m.labelIds = [...new Set([...m.labelIds.filter((l) => !remove.includes(l)), ...add])];
  });
});

describe('snooze', () => {
  it('leaves the inbox and comes back unread at its time, once', async () => {
    await snooze(kim, ['a'], NOON);
    expect(labels('a')).toEqual(['']);
    expect(await wakeDue(NOW)).toEqual({ back: 0, failed: 0 });
    expect(await wakeDue(NOON)).toEqual({ back: 1, failed: 0 });
    expect(labels('a')).toEqual(['INBOX,UNREAD']);
    expect(told).toEqual([{ to: 'kim', title: 'Back in your inbox' }]);
    expect(rows.size).toBe(0);
    expect(await wakeDue(NOON)).toEqual({ back: 0, failed: 0 });
  });
  it('only takes times it can keep, and changes nothing otherwise', async () => {
    for (const at of ['2026-12-30T04:00:00Z', '2026-12-29T15:00:00Z', '2027-06-01T18:00:00Z']) await expect(snooze(kim, ['a'], new Date(at))).rejects.toMatchObject({ code: 'E_BAD_TIME' });
    // Early evening in Los Angeles is after the last run.
    await expect(snooze({ ...kim, timezone: 'America/Los_Angeles' }, ['a'], new Date('2026-12-30T01:30:00Z'))).rejects.toThrow('Central time');
    expect([rows.size, gmail.modifyThread.mock.calls.length]).toEqual([0, 0]);
  });
  it('keeps every change when several come at once', async () => {
    await Promise.all(['a', 'b', 'c'].map((id) => snooze(kim, [id], NOON)));
    expect((await napsOf('kim')).map((n) => n.id).sort()).toEqual(['a', 'b', 'c']);
    await Promise.all([forget('kim', ['a']), forget('kim', ['b'])]);
    expect((await napsOf('kim')).map((n) => n.id)).toEqual(['c']);
  });
  it('has a limit', async () => {
    const ids = Array.from({ length: MOST }, (_, i) => `t${i}`);
    ids.forEach((id) => mail.set(id, { messages: [thread(['INBOX'])] }));
    await snooze(kim, ids, NOON);
    await expect(snooze(kim, ['a'], NOON)).rejects.toThrow('100');
    await snooze(kim, ['t1'], new Date('2026-12-30T14:00:00Z'));
    expect(await napsOf('kim')).toHaveLength(MOST);
  });
  it('is as it was when Gmail is disconnected', async () => {
    await snooze(kim, ['a'], NOON);
    const was = rows.get('snoozed:kim');
    broken.set('kim', new HttpError(502, 'Connect again', 'E_GMAIL_AUTH'));
    await expect(snooze(kim, ['a', 'b'], new Date('2026-12-30T14:00:00Z'))).rejects.toThrow('Connect again');
    expect(rows.get('snoozed:kim')).toBe(was);
  });
});

describe('stillAway', () => {
  const since = Date.parse('2026-12-29T00:00:00Z');
  const was = thread([]);
  it('knows an answer, even one that was archived since', () => {
    expect(stillAway({ messages: [was] }, since)).toBe(true);
    expect(stillAway({ messages: [was, thread(['INBOX', 'UNREAD'], '2026-12-29T09:00:00Z')] }, since)).toBe(false);
    expect(stillAway({ messages: [was, thread([], '2026-12-29T09:00:00Z')] }, since)).toBe(false);
    // Their own reply is no answer.
    expect(stillAway({ messages: [was, thread(['SENT'], '2026-12-29T09:00:00Z')] }, since)).toBe(true);
  });
  it('leaves what was deleted alone', () => {
    expect([stillAway({ messages: [thread(['TRASH'])] }, since), stillAway({ messages: [thread(['SPAM'])] }, since), stillAway({}, since)]).toEqual([false, false, false]);
  });
});

describe('wakeDue', () => {
  it('asks nothing more when nobody snoozed anything', async () => {
    expect(await wakeDue(NOON)).toEqual({ back: 0, failed: 0 });
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
  it('drops one that was answered, deleted for good or put back', async () => {
    await snooze(kim, ['a', 'b', 'c'], NOON);
    mail.get('a')!.messages.push(thread(['INBOX'], '2026-12-29T17:00:00Z'));
    mail.delete('b');
    mail.set('c', { messages: [thread(['INBOX'])] });
    expect(await wakeDue(NOON)).toEqual({ back: 0, failed: 0 });
    expect([labels('a'), labels('c'), rows.size, told.length]).toEqual([['', 'INBOX'], ['INBOX'], 0, 0]);
  });
  it("isn't held up by someone whose Gmail is gone, and tells them once", async () => {
    await snooze(kim, ['a'], NOON);
    await snooze(sam, ['b'], NOON);
    broken.set('kim', new HttpError(502, 'Connect again', 'E_GMAIL_AUTH'));
    expect(await wakeDue(NOON)).toEqual({ back: 1, failed: 1 });
    expect(labels('b')).toEqual(['INBOX,UNREAD']);
    await wakeDue(new Date(NOON.getTime() + 900_000));
    expect(told.filter((t) => t.to === 'kim')).toHaveLength(1);
    // Connected again in time.
    broken.clear();
    expect(await wakeDue(new Date(NOON.getTime() + 86_400_000))).toEqual({ back: 1, failed: 0 });
    expect([labels('a'), rows.size]).toEqual([['INBOX,UNREAD'], 0]);
  });
  it('tries again after trouble with one, but not for ever', async () => {
    await snooze(kim, ['a', 'b'], NOON);
    gmail.modifyThread.mockImplementation(async (id: string) => {
      if (id === 'a') throw new GmailError('other', 'Precondition check failed.');
    });
    expect(await wakeDue(NOON)).toEqual({ back: 1, failed: 1 });
    expect((await napsOf('kim')).map((n) => n.id)).toEqual(['a']);
    await wakeDue(new Date(NOON.getTime() + 8 * 86_400_000));
    expect(rows.size).toBe(0);
  });
  it('forgets whoever left, and survives a row it cannot read', async () => {
    await snooze(sam, ['b'], NOON);
    users[1] = { ...sam, disabled: true };
    rows.set('snoozed:kim', 'nonsense');
    expect(await wakeDue(NOON)).toEqual({ back: 0, failed: 0 });
    expect([...rows.keys()]).toEqual(['snoozed:kim']);
    await snooze(kim, ['a'], NOON);
    expect(await napsOf('kim')).toHaveLength(1);
  });
});
