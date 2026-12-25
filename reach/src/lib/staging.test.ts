import { describe, expect, it } from 'vitest';
import { buildMime, toBase64Url } from './mime';
import { isStaging, stagingBlock } from './staging';

const mail = (to: string) => toBase64Url(buildMime({ fromName: 'Sam', fromEmail: 'sam@acmutd.co', to, subject: 'Hi', text: 'To: kim@acmutd.co', html: 'x' }));

describe('staging', () => {
  it('is on for the setting and for every Vercel preview, never for the live site', () => {
    expect([{ SPARK_ENV: 'staging' }, { VERCEL_ENV: 'preview' }, { VERCEL_ENV: 'production' }, {}].map((e) => isStaging(e))).toEqual([true, true, false, false]);
  });
  it('only lets email out to the team', () => {
    const env = { SPARK_ENV: 'staging' };
    expect(stagingBlock(mail('kim@acmutd.co'), env)).toBeNull();
    for (const to of ['dana@northwind.com', 'kim@acmutd.co.evil.com', 'kim@notacmutd.co', 'dana@northwind.com@acmutd.co']) expect(stagingBlock(mail(to), env)).toContain('only emails @acmutd.co');
    expect(stagingBlock(mail('dana@northwind.com'), {})).toBeNull();
  });
});
