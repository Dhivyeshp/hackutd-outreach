import { beforeEach, expect, it, vi } from 'vitest';
import { authOptions } from './auth';

const { update, settings } = vi.hoisted(() => ({ update: vi.fn(), settings: new Map<string, string>() }));
vi.mock('./db', () => ({ prisma: { user: { findUnique: async () => ({ id: 'kim', name: 'Kim', email: 'kim@acmutd.co', role: 'ORGANIZER', disabled: false }), update }, setting: { upsert: async ({ create }: { create: { key: string; value: string } }) => void settings.set(create.key, create.value) } } }));
vi.mock('./crypto', () => ({ encryptSecret: (s: string) => `locked:${s}` }));

const scope = (...names: string[]) => `openid ${names.map((n) => `https://www.googleapis.com/auth/gmail.${n}`).join(' ')}`;
const signIn = (account: object) => authOptions.callbacks!.signIn!({ account, profile: { email: 'kim@acmutd.co', email_verified: true, hd: 'acmutd.co' } } as unknown as Parameters<NonNullable<NonNullable<typeof authOptions.callbacks>['signIn']>>[0]);
const gmail = (granted: string) => signIn({ provider: 'gmail', refresh_token: 'r', scope: granted });

beforeEach(() => {
  update.mockReset();
  settings.clear();
});

it('connects and notes what Google allowed', async () => {
  expect(await gmail(scope('send', 'readonly', 'modify'))).toBe(true);
  expect(update).toHaveBeenCalledWith({ where: { id: 'kim' }, data: { encryptedRefreshToken: 'locked:r', gmailConnected: true } });
  expect(settings.get('gmailScope:kim')).toContain('gmail.modify');
});
it('still connects when they leave the new permission out, and forgets an earlier yes', async () => {
  settings.set('gmailScope:kim', scope('send', 'readonly', 'modify'));
  await gmail(scope('send', 'readonly'));
  expect(update.mock.calls[0][0].data.gmailConnected).toBe(true);
  expect(settings.get('gmailScope:kim')).not.toContain('modify');
});
it('leaves the note alone on an ordinary sign-in, or without the two it needs', async () => {
  await signIn({ provider: 'google', scope: 'openid email profile' });
  await gmail(scope('modify'));
  expect(update).not.toHaveBeenCalled();
  expect(settings.size).toBe(0);
});
