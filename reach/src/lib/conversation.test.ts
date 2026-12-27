import { describe, expect, it } from 'vitest';
import { draftPrompt } from './draft-reply';
import { attachedFiles, readableText } from './gmail-parse';
import { buildMime } from './mime';
import { pingBody } from './ping';
import { stripQuoted } from './reply';

const b64 = (s: string) => Buffer.from(s).toString('base64url');

describe('reading an email', () => {
  it('uses the plain text when there is some, else the HTML as text', () => {
    const html = { mimeType: 'text/html', body: { data: b64('<p>Hello <b>there</b></p>') } };
    expect(readableText({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64('Hi') } }, html] })).toBe('Hi');
    expect(readableText({ mimeType: 'multipart/mixed', parts: [html] })).toContain('Hello there');
    expect(readableText(html)).not.toContain('<');
  });
  it('lists attachments however deep', () => expect(attachedFiles({ parts: [{ parts: [{ partId: '0.1', filename: 'deck.pdf', body: { size: 9 } }] }, { partId: '1', filename: '' }] })).toEqual([{ part: '0.1', name: 'deck.pdf', size: 9 }]));
  it('drops a quote whose "wrote:" wrapped onto its own line', () =>
    expect(stripQuoted('Sounds good\n\nOn Mon, Dec 22, 2026 at 3:04 PM Kim Tran <kim@acmutd.co>\nwrote:\n\n> hi').trim()).toBe('Sounds good'));
});

describe('answering in the same conversation', () => {
  const mail = { fromName: 'Kim', fromEmail: 'kim@acmutd.co', to: 'a@b.com', subject: 'Re: hi', text: 'x', html: 'x' };
  it('points at the email it answers', () => {
    const raw = buildMime({ ...mail, inReplyTo: '<2@b>', references: '<1@a> <2@b>' });
    expect(raw).toContain('In-Reply-To: <2@b>\r\nReferences: <1@a> <2@b>\r\n');
    expect(raw).not.toContain('List-Unsubscribe');
  });
  it('refuses a header with a line break in it', () => expect(() => buildMime({ ...mail, inReplyTo: '<1>\r\nBcc: x@y.z' })).toThrow());
});

it('hides addresses and phone numbers from the AI', () => {
  const p = draftPrompt({ sender: 'Kim', org: 'Acme', name: 'Dana', notes: "Don't mention Alan, dana@acme.com", emails: [{ mine: false, from: 'x', text: 'Call me at 214-555-0133' }] });
  expect(p).not.toMatch(/dana@acme|555-0133/);
  expect(p).toContain("Don't mention Alan");
});

describe('ping', () => {
  it('fits Slack and Discord, and pings nobody by accident', () => {
    expect(pingBody('https://hooks.slack.com/x', '<!channel> A&B')).toEqual({ text: '&lt;!channel&gt; A&amp;B' });
    expect(pingBody('https://discord.com/api/webhooks/x', '@everyone')).toEqual({ content: '@everyone', allowed_mentions: { parse: [] } });
  });
});
