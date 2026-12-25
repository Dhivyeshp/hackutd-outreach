import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ user: { findUnique: vi.fn() }, processedMessage: { createMany: vi.fn() } }));
vi.mock('./db', () => ({ prisma: db }));
import { makeCode, redeemCode, sessionCookie } from './desktop-login';

const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
beforeEach(() => {
  vi.useRealTimers();
  process.env.NEXTAUTH_SECRET = 's';
  db.user.findUnique.mockResolvedValue({ id: 'u', email: 'sam@acmutd.co', disabled: false });
  db.processedMessage.createMany.mockResolvedValue({ count: 1 });
});

describe('desktop sign-in codes', () => {
  it('works once, for the app that asked', async () => {
    const code = await makeCode('sam@acmutd.co', challenge);
    await expect(redeemCode(code, 'w'.repeat(43))).rejects.toThrow('no longer good');
    await expect(redeemCode(code, verifier)).resolves.toBe('sam@acmutd.co');
    db.processedMessage.createMany.mockResolvedValue({ count: 0 });
    await expect(redeemCode(code, verifier)).rejects.toThrow('no longer good');
  });
  it('refuses old codes, sessions passed off as codes, and people who were removed', async () => {
    await expect(redeemCode((await sessionCookie('sam@acmutd.co')).value, verifier)).rejects.toThrow('no longer good');
    const code = await makeCode('sam@acmutd.co', challenge);
    db.user.findUnique.mockResolvedValue({ id: 'u', email: 'sam@acmutd.co', disabled: true });
    await expect(redeemCode(code, verifier)).rejects.toThrow('no longer good');
    db.user.findUnique.mockResolvedValue({ id: 'u', email: 'sam@acmutd.co', disabled: false });
    vi.useFakeTimers({ now: Date.now() + 120_000 });
    await expect(redeemCode(code, verifier)).rejects.toThrow('no longer good');
  });
});
