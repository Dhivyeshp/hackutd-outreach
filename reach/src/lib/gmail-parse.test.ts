import { describe, expect, it } from 'vitest';
import { addressOf, attachedFiles, extractText, headerValue, richBody } from './gmail-parse';

const b64 = (s: string) => Buffer.from(s).toString('base64url');

describe('gmail-parse', () => {
  it('reads headers case-insensitively', () => {
    expect(headerValue({ headers: [{ name: 'From', value: 'a@b.com' }] }, 'from')).toBe('a@b.com');
    expect(headerValue({ headers: [] }, 'from')).toBe('');
    expect(headerValue(undefined, 'from')).toBe('');
  });
  it('extracts nested text/plain', () => {
    const payload = {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64('hello') } },
        { mimeType: 'text/html', body: { data: b64('<p>hello</p>') } },
      ],
    };
    expect(extractText(payload)).toBe('hello');
  });
  it('falls back to body data when single-part', () => {
    expect(extractText({ mimeType: 'text/html', body: { data: b64('x') } })).toBe('x');
    expect(extractText(null)).toBe('');
  });
  it('addressOf', () => {
    expect(addressOf('Jane <Jane@X.edu>')).toBe('jane@x.edu');
    expect(addressOf('jane@x.edu')).toBe('jane@x.edu');
  });
});

describe('richBody', () => {
  const picture = (partId: string, id: string, filename = '') => ({ partId, mimeType: 'image/png', filename, headers: id ? [{ name: 'Content-ID', value: `<${id}>` }] : [], body: { attachmentId: 'a' + partId } });
  const html = (s: string) => ({ partId: '0', mimeType: 'text/html', body: { data: b64(s) } });
  const src = (p: string) => `/pic/${p}`;

  it('points inline pictures at our own address and lists the ones the text never places', () => {
    const payload = { mimeType: 'multipart/related', parts: [html('<img src="cid:Logo%401"><img src="cid:gone">'), picture('1', 'logo@1', 'logo.png'), picture('2', '', 'booth.png')] };
    expect(richBody(payload, src)).toEqual({ html: '<img src="/pic/1"><img src="cid:gone">', pictures: [{ src: '/pic/2', name: 'booth.png' }] });
    expect(attachedFiles(payload).map((f) => f.name)).toEqual([]);
  });
  it('never treats an SVG as a picture', () => {
    const payload = { mimeType: 'multipart/mixed', parts: [html('hi'), { partId: '1', mimeType: 'image/svg+xml', filename: 'x.svg', body: { attachmentId: 'a' } }] };
    expect(richBody(payload, src).pictures).toEqual([]);
    expect(attachedFiles(payload).map((f) => f.name)).toEqual(['x.svg']);
  });
  it('has no HTML for a plain email', () => {
    expect(richBody({ mimeType: 'text/plain', body: { data: b64('hi') } }, src)).toEqual({ html: null, pictures: [] });
  });
});
