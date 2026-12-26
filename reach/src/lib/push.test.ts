import { createECDH } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ pushDevice: { findMany: vi.fn(), deleteMany: vi.fn() }, pushNote: { createMany: vi.fn(), deleteMany: vi.fn() } }));
const send = vi.hoisted(() => vi.fn());
vi.mock('./db', () => ({ prisma: db }));
vi.mock('web-push', () => ({ sendNotification: send }));
import { isPushService, pushTo, replyPushes, vapidKeys } from './push';

const SECRET = Buffer.alloc(32, 7).toString('base64');
const news = { title: 'Northwind replied', body: 'x'.repeat(500), url: '/c/1', tag: 't' };
beforeEach(() => {
  vi.clearAllMocks();
  process.env.ENCRYPTION_KEY = SECRET;
});

describe('vapidKeys', () => {
  it('gives the same matching pair every time, and another one for another secret', () => {
    const { publicKey, privateKey } = vapidKeys(SECRET);
    expect(vapidKeys(SECRET)).toEqual({ publicKey, privateKey });
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    expect(ecdh.getPublicKey('base64url')).toBe(publicKey);
    expect(Buffer.from(privateKey, 'base64url')).toHaveLength(32);
    expect(vapidKeys(Buffer.alloc(32, 8).toString('base64')).publicKey).not.toBe(publicKey);
  });
});

describe('isPushService', () => {
  it('only accepts the services browsers use', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/a', 'https://web.push.apple.com/a', 'https://updates.push.services.mozilla.com/a', 'https://wns2-by3p.notify.windows.com/w/?t=a']) expect(isPushService(ok)).toBe(true);
    for (const bad of ['http://fcm.googleapis.com/a', 'https://localhost/a', 'https://169.254.169.254/', 'https://evil-push.apple.com.attacker.io/a', 'https://notpush.apple.com/a', 'https://fcm.googleapis.com:22/a', 'https://a@fcm.googleapis.com/', 'nope']) expect(isPushService(bad)).toBe(false);
  });
});

describe('pushTo', () => {
  const device = (id: string) => ({ id, endpoint: `https://fcm.googleapis.com/${id}`, p256dh: 'p', auth: 'a' });
  it('forgets browsers that are gone, keeps ones that only failed, and never throws', async () => {
    db.pushDevice.findMany.mockResolvedValue([device('ok'), device('gone'), device('busy')]);
    send.mockImplementation(async ({ endpoint }: { endpoint: string }) => {
      if (endpoint.endsWith('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (endpoint.endsWith('busy')) throw Object.assign(new Error('busy'), { statusCode: 503 });
    });
    await pushTo(['u'], news);
    expect(send).toHaveBeenCalledTimes(3);
    expect(JSON.parse(send.mock.calls[0][1]).body).toHaveLength(180);
    expect(db.pushNote.createMany.mock.calls[0][0].data).toMatchObject([{ userId: 'u', url: '/c/1' }]);
    expect(db.pushDevice.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['gone'] } } });
    db.pushDevice.findMany.mockRejectedValue(new Error('db down'));
    await expect(pushTo(['u'], news)).resolves.toBeUndefined();
  });
});

describe('replyPushes', () => {
  const a = (id: string) => ({ id, who: `Co ${id}`, text: 'hi' });
  it('sends a few one by one and a pile as one', () => {
    expect(replyPushes([a('1'), a('1'), a('2')]).map((p) => p.url)).toEqual(['/c/1', '/c/2']);
    expect(replyPushes(['1', '2', '3', '4', '5'].map(a))).toEqual([{ title: '5 new replies', body: 'Co 1, Co 2, Co 3 and 2 more', url: '/todo', tag: 'replies' }]);
  });
});
