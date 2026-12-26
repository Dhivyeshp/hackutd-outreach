import { describe, expect, it } from 'vitest';
import { matching, settle } from './suggest';

const p = (email: string, name = '') => ({ email, name });

describe('suggesting people', () => {
  it('keeps one entry per address, most often first, without you or robots', () => {
    expect(settle([p('Lee@Acme.com', 'lee@acme.com'), p('bo@acme.com', 'Bo'), p('lee@acme.com', 'Lee Ray'), p('me@x.co'), p('no-reply@x.co'), p('notifications@github.com'), p('not an address')], 'ME@x.co')).toEqual([p('lee@acme.com', 'Lee Ray'), p('bo@acme.com', 'Bo')]);
  });
  it('matches the start of a name, an address or a company, and never twice', () => {
    const known = [p('lee@acme.com', 'Lee Ray'), p('sam@brand.co', 'Sam O')];
    const listed = [{ ...p('lee@acme.com', 'Lee Ray'), org: 'Acme', first: true }];
    expect(matching(known, listed, 'ra', [])[0]).toEqual(listed[0]);
    expect(matching(known, [], 'brand', []).map((x) => x.email)).toEqual(['sam@brand.co']);
    expect(matching(known, [], 'ee', [])).toEqual([]);
    expect(matching(known, listed, 'lee', ['LEE@acme.com'])).toEqual([]);
    expect(matching(known, listed, ' ', [])).toEqual([]);
  });
});
