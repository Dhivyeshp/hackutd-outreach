import { describe, expect, it } from 'vitest';
import { buildMime } from './mime';
import { withForward, withQuote } from './quote';
import { stripQuoted } from './reply';

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const TZ = 'America/Chicago';
const headers = (h: Record<string, string>) => Object.entries(h).map(([name, value]) => ({ name, value }));
const mail = {
  id: 'm1',
  internalDate: String(Date.parse('2026-12-22T21:04:00Z')),
  payload: {
    headers: headers({ From: 'Dana <dana@b.example>', To: 'kim@acmutd.co', Subject: 'Gold' }),
    parts: [
      { mimeType: 'text/plain', body: { data: b64('Hi Kim\n> older') } },
      { mimeType: 'text/html', body: { data: b64('<!DOCTYPE html><html><head><title>x</title><style>p{color:red}</style></head><body bgcolor="#fff"><p>Hi <b>Kim</b></p><img src="cid:Logo@1"><script>alert(1)</script></body></html>') } },
      { mimeType: 'image/png', partId: '2', filename: '', headers: headers({ 'Content-ID': '<logo@1>' }), body: { attachmentId: 'a', size: 3 } },
      { mimeType: 'application/pdf', partId: '3', filename: 'deck.pdf', body: { attachmentId: 'b', size: 4 } },
    ],
  },
};

describe('withQuote', () => {
  const l = withQuote('Sure', mail, TZ);
  it('puts the email it answers under it, and SPARK can take it off again', () => {
    expect(l.text).toBe('Sure\n\nOn Tue, Dec 22, 2026 at 3:04 PM Dana <dana@b.example> wrote:\n\n> Hi Kim\n>> older');
    expect(stripQuoted(l.text).trim()).toBe('Sure');
  });
  it('keeps its formatting but no page, script or lost picture', () => {
    expect(l.html).toContain('<p>Hi <b>Kim</b></p>');
    expect(l.html).toContain('Dana &lt;dana@b.example&gt; wrote:');
    expect(l.html).not.toMatch(/<html|<body|<title|alert|cid:/i);
  });
});

describe('withForward', () => {
  const gmail = { getMessage: async () => mail as never, getAttachment: async (_: string, id: string) => b64(id === 'a' ? 'png' : 'deck') };
  it('takes the words, the files and the pictures along', async () => {
    const f = await withForward('See below', gmail, 'm1', { timezone: TZ });
    expect(f.text).toMatch(/^See below\n\n-+ Forwarded message -+\nFrom: Dana <dana@b\.example>\nDate: Tue.*\nSubject: Gold\nTo: kim@acmutd\.co\n\nHi Kim/);
    expect(f.files.map((x) => [x.name, x.cid, Buffer.from(x.data).toString()])).toEqual([['picture', 'logo@1', 'png'], ['deck.pdf', undefined, 'deck']]);
    const raw = buildMime({ fromName: 'Kim', fromEmail: 'kim@acmutd.co', to: ['a@x.example', 'b@x.example'], subject: 'Fwd: Gold', ...f });
    expect(raw).toMatch(/multipart\/mixed[\s\S]*multipart\/related[\s\S]*multipart\/alternative[\s\S]*Content-ID: <logo@1>[\s\S]*deck\.pdf/);
    expect(raw).toContain('To: a@x.example,\r\n b@x.example\r\n');
  });
  it('refuses rather than leave a file out', async () => {
    await expect(withForward('', { ...gmail, getAttachment: async () => '' }, 'm1', { timezone: TZ })).rejects.toThrow(/Couldn't get/);
  });
});
