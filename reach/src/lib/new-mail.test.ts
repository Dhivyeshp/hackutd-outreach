import { describe, expect, it } from 'vitest';
import { mailPushes } from './new-mail';

const mail = (n: number) => Array.from({ length: n }, (_, i) => ({ thread: `t${i}`, from: `P${i}`, subject: `S${i}`, contact: i === 1 ? 'c1' : null }));

describe('mailPushes', () => {
  it('gives a few emails one each, opening the contact when there is one', () => {
    expect(mailPushes(mail(2), 2)).toEqual([{ title: 'P0', body: 'S0', url: '/mail/t0', tag: 'mail-t0' }, { title: 'P1', body: 'S1', url: '/c/c1', tag: 'contact-c1' }]);
    expect(mailPushes([], 0)).toEqual([]);
  });
  it('makes one out of many', () => {
    expect(mailPushes(mail(20), 40)).toEqual([{ title: '40 new emails', body: 'P0, P1, P2', url: '/', tag: 'mail' }]);
  });
});
