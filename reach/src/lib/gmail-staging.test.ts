import { afterEach, describe, expect, it, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn(async () => ({ data: { id: 'm', threadId: 't' } })));
vi.mock('googleapis', () => ({ google: { auth: { OAuth2: class { setCredentials() {} } }, gmail: () => ({ users: { messages: { send } } }) } }));
vi.mock('./crypto', () => ({ decryptSecret: () => 'token' }));
import { GmailClient } from './gmail';
import { buildMime, toBase64Url } from './mime';

const raw = (to: string) => toBase64Url(buildMime({ fromName: 'Sam', fromEmail: 'sam@acmutd.co', to, subject: 'Hi', text: 'x', html: 'x' }));
afterEach(() => vi.unstubAllEnvs());

describe('sending from a staging copy', () => {
  it('never reaches Gmail for a sponsor, and does for the team and on the live site', async () => {
    const gmail = GmailClient.forRefreshToken('secret');
    vi.stubEnv('SPARK_ENV', 'staging');
    await expect(gmail.send(raw('dana@northwind.com'))).rejects.toThrow('only emails @acmutd.co');
    await expect(gmail.send(raw('dana@northwind.com'), 'thread')).rejects.toThrow('only emails @acmutd.co');
    expect(send).not.toHaveBeenCalled();
    await gmail.send(raw('kim@acmutd.co'));
    vi.stubEnv('SPARK_ENV', '');
    await gmail.send(raw('dana@northwind.com'));
    expect(send).toHaveBeenCalledTimes(2);
    // Big emails take the upload address, past the same check.
    const big = (to: string) => toBase64Url(buildMime({ fromName: 'Sam', fromEmail: 'sam@acmutd.co', to, subject: 'Hi', text: 'x', html: 'x', files: [{ name: 'a.pdf', type: 'application/pdf', data: new Uint8Array(1_500_000) }] }));
    await gmail.send(big('dana@northwind.com'), 'thread');
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ requestBody: { threadId: 'thread' }, media: { mimeType: 'message/rfc822', body: expect.stringContaining('multipart/mixed') } }));
    vi.stubEnv('SPARK_ENV', 'staging');
    await expect(gmail.send(big('dana@northwind.com'), 'thread')).rejects.toThrow('only emails @acmutd.co');
  });
});
