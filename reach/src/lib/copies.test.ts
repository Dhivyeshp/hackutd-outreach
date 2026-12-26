import { describe, expect, it } from 'vitest';
import { andOthers, readAddresses, tidyCopies } from './copies';
import { buildMime, toBase64Url } from './mime';
import { stagingBlock } from './staging';

const mail = { fromName: 'Kim', fromEmail: 'kim@acmutd.co', to: 'a@acmutd.co', subject: 's', text: 't', html: 't' };

describe('copies', () => {
  it('reads typed and pasted addresses, and says what is not one', () => {
    expect(readAddresses('"Fox, Al" <al@acme.com>, Lee <Lee@Acme.com>; bo@acme.com dee@acme.com, oops')).toMatchObject({ found: ['al@acme.com', 'lee@acme.com', 'bo@acme.com', 'dee@acme.com'], left: 'oops' });
    expect(readAddresses('lee@acme').left).toBe('lee@acme');
  });
  it('never sends anyone the same email twice', () => {
    expect(tidyCopies({ cc: ['A@x.co', 'b@x.co', 'b@x.co'], bcc: ['b@x.co', 'c@x.co', 'me@x.co'] }, ['a@x.co', 'me@x.co'])).toEqual({ cc: ['b@x.co'], bcc: ['c@x.co'] });
    expect(andOthers('a', { cc: ['b'], bcc: [] })).toBe('a and 1 other');
  });
  it('writes one address per line, and refuses anything that could add a header', () => {
    expect(buildMime({ ...mail, cc: ['b@x.co', 'c@x.co'], bcc: ['d@x.co'] })).toContain('\r\nCc: b@x.co,\r\n c@x.co\r\nBcc: d@x.co\r\n');
    expect(buildMime({ ...mail, cc: [], bcc: [] })).not.toMatch(/^B?cc:/im);
    for (const bad of ['b@x.co\r\nX: y', 'b@x.co, c@x.co', 'b', '<b@x.co>']) expect(() => buildMime({ ...mail, cc: [bad] })).toThrow();
  });
  it('keeps staging from copying in anyone outside', () => {
    const block = (m: object) => stagingBlock(toBase64Url(buildMime({ ...mail, ...m })), { SPARK_ENV: 'staging' });
    expect(block({ cc: ['b@acmutd.co'], bcc: ['c@acmutd.co'] })).toBeNull();
    expect(block({ cc: ['b@acmutd.co', 'x@acme.com'] })).toContain('x@acme.com');
    expect(block({ bcc: ['b@acmutd.co', 'x@acme.com'] })).toContain('x@acme.com');
  });
});
