import { afterEach, describe, expect, it, vi } from 'vitest';
import { admit, admitToNews, eventQuery, liveFor, nudge, newsFor, parseChannel, sign, tellNews } from './live';
import { typingLine } from './typing';

// The worked examples from Pusher's own docs.
const DOCS = { id: '3', key: '278d425bdf160c739803', secret: '7ad3773142a6692b25b8' };
const setKeys = (cluster = 'us2') => {
  vi.stubEnv('PUSHER_APP_ID', DOCS.id);
  vi.stubEnv('PUSHER_KEY', DOCS.key);
  vi.stubEnv('PUSHER_SECRET', DOCS.secret);
  vi.stubEnv('PUSHER_CLUSTER', cluster);
};
const noKeys = () => ['PUSHER_APP_ID', 'PUSHER_KEY', 'PUSHER_SECRET', 'PUSHER_CLUSTER'].forEach((k) => vi.stubEnv(k, ''));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Pusher signatures', () => {
  it('match the documented ones', () => {
    expect(sign(DOCS.secret, '1234.1234:private-foobar')).toBe('58df8b0c36d6982b82c3ecf6b4662e34fe8c25bba48f5369f135bf843651c3a4');
    expect(sign(DOCS.secret, '1234.1234:presence-foobar:{"user_id":10,"user_info":{"name":"Mr. Channels"}}')).toBe('31935e7d86dba64c2a90aed31fdc61869f9b22ba9d8863bba239c03ca481bc80');
    expect(eventQuery(DOCS, '{"name":"foo","channels":["project-3"],"data":"{\\"some\\":\\"data\\"}"}', 1353088179)).toContain('auth_signature=da454824c97ba181a32ccc17a72625ba02771f50b50e1e7430e47a1f3f457e6c');
  });
});

describe('live chat', () => {
  it('is off without keys, and with a cluster that is not a plain name', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    noKeys();
    expect(liveFor('contact', 'c1')).toBeNull();
    expect(admit({ id: 'u1', name: 'Kim', email: 'k@x' }, '1.1', 'presence-contact-c1')).toBeNull();
    setKeys('evil.example/');
    expect(liveFor('contact', 'c1')).toBeNull();
    await nudge('contact', 'c1', 'u1');
    expect(fetched).not.toHaveBeenCalled();
  });
  it('gives the page the key but never the secret', () => {
    setKeys();
    expect(liveFor('mail', 'm1')).toEqual({ key: DOCS.key, cluster: 'us2', channel: 'presence-mail-m1' });
  });
  it('says only that something changed, and a failure never throws', async () => {
    setKeys();
    const fetched = vi.fn().mockRejectedValue(new Error('down'));
    vi.stubGlobal('fetch', fetched);
    await nudge('contact', 'c1', 'u1');
    expect(JSON.parse(fetched.mock.calls[0][1].body)).toEqual({ name: 'changed', channels: ['presence-contact-c1'], data: '{"by":"u1"}' });
  });
  it('lets people hear only their own notifications, and never says what they are', async () => {
    setKeys();
    const mine = newsFor('u1')!.channel;
    expect(admitToNews('u1', '1.1', mine)).toEqual({ auth: `${DOCS.key}:${sign(DOCS.secret, `1.1:${mine}`)}` });
    expect(admitToNews('u2', '1.1', mine)).toBeNull();
    const fetched = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetched);
    await tellNews(['u1', 'u2']);
    const sent = JSON.parse(fetched.mock.calls[0][1].body);
    expect(sent).toMatchObject({ name: 'news', channels: ['private-user-u1', 'private-user-u2'] });
    expect(Object.keys(JSON.parse(sent.data))).toEqual(['at']);
  });
  it('only knows its own channels', () => {
    expect(parseChannel('presence-contact-abc')).toEqual({ kind: 'contact', id: 'abc' });
    for (const c of ['private-contact-abc', 'presence-other-abc', 'presence-mail-', 'presence-mail-a:b']) expect(parseChannel(c)).toBeNull();
  });
});

it('says who is typing', () => {
  expect([[], ['Kim'], ['Kim', 'Sam'], ['Kim', 'Sam', 'Ana']].map(typingLine)).toEqual(['', 'Kim is typing…', 'Kim and Sam are typing…', '3 people are typing…']);
});
