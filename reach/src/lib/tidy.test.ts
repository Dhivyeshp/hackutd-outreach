import type { User } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GmailError } from './gmail';
import { tidy } from './tidy';

const { settings, gmail } = vi.hoisted(() => ({ settings: new Map<string, string>(), gmail: { modifyThread: vi.fn(), binThread: vi.fn() } }));
vi.mock('./db', () => ({ prisma: {} }));
vi.mock('./settings', () => ({ getSetting: async (k: string) => settings.get(k) ?? null, upsertSetting: async (k: string, v: string) => void settings.set(k, v) }));
vi.mock('./conversation', () => ({ withGmail: (_: unknown, work: (g: typeof gmail) => unknown) => work(gmail) }));

const kim = { id: 'kim', gmailConnected: true, encryptedRefreshToken: 'x' } as User;
const ALL = ['send', 'readonly', 'modify'].map((s) => `https://www.googleapis.com/auth/gmail.${s}`).join(' ');

beforeEach(() => {
  settings.clear();
  settings.set('gmailScope:kim', `openid ${ALL}`);
  gmail.modifyThread.mockReset();
  gmail.binThread.mockReset();
});

describe('tidy', () => {
  it('never calls Gmail for someone who has not allowed it', async () => {
    for (const note of [null, '', 'openid https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly']) {
      settings.clear();
      if (note !== null) settings.set('gmailScope:kim', note);
      await expect(tidy(kim, 'archive', ['a'])).rejects.toMatchObject({ code: 'E_GMAIL_SCOPE' });
    }
    // A super admin looking as Kim has no key to their Gmail.
    await expect(tidy({ ...kim, encryptedRefreshToken: null }, 'archive', ['a'])).rejects.toMatchObject({ code: 'E_GMAIL_NOT_CONNECTED' });
    expect(gmail.modifyThread).not.toHaveBeenCalled();
  });
  it('takes things out of Trash before putting them in the inbox', async () => {
    const calls: string[] = [];
    gmail.binThread.mockImplementation(async (_, to) => void calls.push(to));
    gmail.modifyThread.mockImplementation(async (_, labels) => void calls.push(JSON.stringify(labels)));
    await tidy(kim, 'restore', ['a']);
    expect(calls).toEqual(['untrash', '{"add":["INBOX"],"remove":["SPAM"]}']);
  });
  it('does each once, five at a time, and names the ones that failed', async () => {
    let now = 0;
    let most = 0;
    gmail.binThread.mockImplementation(async (id: string) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r));
      now--;
      if (id === 't7') throw new GmailError('other', 'Requested entity was not found.');
    });
    const ids = Array.from({ length: 20 }, (_, i) => `t${i}`);
    expect(await tidy(kim, 'trash', [...ids, 't1'])).toEqual({ failed: ['t7'], why: 'Requested entity was not found.' });
    expect([gmail.binThread.mock.calls.length, most]).toEqual([20, 5]);
  });
  it('stops when Gmail says it is not allowed, and remembers that', async () => {
    gmail.modifyThread.mockRejectedValue(new GmailError('other', 'Request had insufficient authentication scopes.'));
    await expect(tidy(kim, 'star', Array.from({ length: 20 }, (_, i) => `t${i}`))).rejects.toMatchObject({ code: 'E_GMAIL_SCOPE' });
    expect(gmail.modifyThread.mock.calls.length).toBeLessThanOrEqual(5);
    expect(settings.get('gmailScope:kim')).toBe('');
  });
  it('reports the rest as not done when Gmail stops answering halfway', async () => {
    gmail.modifyThread.mockImplementation(async (id: string) => {
      if (id === 't2') throw new GmailError('rate_limit', 'Too many requests');
    });
    const { failed } = await tidy(kim, 'archive', Array.from({ length: 20 }, (_, i) => `t${i}`));
    expect(failed).toContain('t2');
    expect(failed).toContain('t19');
    expect(failed).not.toContain('t0');
  });
});
