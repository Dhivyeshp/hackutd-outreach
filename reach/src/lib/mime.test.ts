import { describe, expect, it } from 'vitest';
import { buildMime, draftMime, toBase64Url } from './mime';

const base = {
  fromName: 'Sam Organizer',
  fromEmail: 'sam@hackutd.co',
  to: 'jane@utd.edu',
  subject: 'Hello',
  text: 'Hi Jane',
  html: '<p>Hi Jane</p>',
};

describe('buildMime', () => {
  const raw = buildMime(base);
  it('has single recipient, no bcc/cc', () => {
    expect(raw).toMatch(/^To: jane@utd\.edu$/m);
    expect(raw).not.toMatch(/^(Bcc|Cc):/im);
  });
  it('sets From display name', () => {
    expect(raw).toMatch(/^From: "Sam Organizer" <sam@hackutd\.co>$/m);
  });
  it('is multipart/alternative with plain then html', () => {
    expect(raw).toMatch(/Content-Type: multipart\/alternative; boundary=/);
    expect(raw.indexOf('text/plain')).toBeLessThan(raw.indexOf('text/html'));
  });
  it('encodes non-ascii subject (RFC 2047)', () => {
    expect(buildMime({ ...base, subject: 'Café' })).toMatch(/^Subject: =\?UTF-8\?B\?/m);
  });
  it('uses CRLF', () => {
    expect(raw).toContain('\r\n');
  });
  it('rejects header injection', () => {
    expect(() => buildMime({ ...base, subject: 'a\r\nBcc: x@y.com' })).toThrow();
    expect(() => buildMime({ ...base, to: 'a@b.com\r\nBcc: x@y.com' })).toThrow();
    expect(() => buildMime({ ...base, to: 'a@b.com, c@d.com' })).toThrow(/one recipient/i);
  });
  it('puts files after the letter, byte for byte, with safe names', () => {
    const data = Buffer.from(Array.from({ length: 300 }, (_, i) => i % 256));
    const mail = buildMime({ ...base, files: [{ name: 'Café "gold" packet.pdf', type: 'application/pdf', data }] });
    expect(mail).toMatch(/Content-Type: multipart\/mixed[\s\S]*multipart\/alternative[\s\S]*application\/pdf/);
    expect(mail).toContain('filename="Cafe _gold_ packet.pdf"');
    expect(mail).toContain("filename*=UTF-8''Caf%C3%A9%20%22gold%22%20packet.pdf");
    const body = /application\/pdf[\s\S]*?\r\n\r\n([\s\S]*?)\r\n--/.exec(mail)![1];
    expect(Buffer.from(body, 'base64').equals(data)).toBe(true);
    expect(Math.max(...mail.split('\r\n').map((l) => l.length))).toBeLessThan(200);
    expect(buildMime({ ...base, files: [{ name: 'a\r\nBcc: x@y.com.pdf', type: 'application/pdf', data }] })).not.toMatch(/^Bcc/m);
    expect(() => buildMime({ ...base, files: [{ name: 'a.pdf', type: 'text/x\r\nBcc: x@y.com', data }] })).toThrow();
  });
  it('marks only template emails as a mailing', () => {
    expect(buildMime(base)).toMatch(/^List-Unsubscribe: /m);
    expect(buildMime({ ...base, personal: true })).not.toMatch(/^List-Unsubscribe/m);
  });
  it('base64url has no padding or unsafe chars', () => {
    expect(toBase64Url(raw)).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe('draftMime', () => {
  const draft = { ...base, to: [], mark: 'x'.repeat(200) };
  it('may be to nobody yet, and folds its mark', () => {
    const raw = draftMime(draft);
    expect(raw).not.toMatch(/^(To|List-Unsubscribe):/m);
    expect(/^X-Spark-Draft: ([^\r]*(?:\r\n [^\r]*)*)/m.exec(raw)![1].replace(/\s/g, '')).toBe(draft.mark);
  });
  it('rejects header injection', () => {
    expect(() => draftMime({ ...draft, to: ['a@b.com\r\nBcc: x@y.com'] })).toThrow();
    expect(() => draftMime({ ...draft, subject: 'a\nBcc: x@y.com' })).toThrow();
    expect(() => draftMime({ ...draft, mark: 'a\nBcc: x@y.com' })).toThrow();
  });
});
