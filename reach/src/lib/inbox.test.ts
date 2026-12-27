import { describe, expect, it } from 'vitest';
import { byNewest, answerTo, rowOf } from './inbox';

const msg = (h: Record<string, string>, labelIds: string[] = [], snippet = '') => ({ labelIds, snippet, internalDate: '1700000000000', payload: { headers: Object.entries(h).map(([name, value]) => ({ name, value })) } });
const ME = 'kim@acmutd.co';

describe('rowOf', () => {
  it('reads like a Gmail row', () => {
    const row = rowOf({ id: 't', historyId: '9', messages: [msg({ From: '"Whitfield, Dana" <dana@b.example>', To: ME, Subject: 'Gold' }, ['INBOX']), msg({ From: `Kim Tran <${ME}>`, To: 'dana@b.example', Subject: 'Re: Gold' }, ['SENT']), msg({ From: 'lee@b.example', Subject: 'Re: Gold' }, ['INBOX', 'UNREAD', 'STARRED'], 'It&#39;s on')] }, ME, 'c1');
    expect(row).toMatchObject({ who: 'Whitfield, me, lee', count: 3, subject: 'Gold', snippet: "It's on", unread: true, starred: true, draft: false, to: 'dana@b.example', contact: 'c1' });
  });
  it('says who a sent email went to and copes with an empty subject', () => {
    expect(rowOf({ id: 't', messages: [msg({ From: ME, To: '"Fox, Al" <al@x.example>, bo@x.example' }, ['SENT'])] }, ME)).toMatchObject({ who: 'me', to: 'Fox, Al, bo@x.example', subject: '(no subject)', count: 1 });
    expect(rowOf({ id: 't', messages: [] }, ME)).toBeNull();
  });
});

describe('answerTo', () => {
  it('answers whoever wrote last, at the address they ask for', () => {
    expect(answerTo([msg({ From: 'Dana <dana@b.example>', 'Reply-To': 'Desk <desk@b.example>', To: `${ME}, Lee <lee@b.example>`, Cc: 'boss@b.example' }), msg({ From: ME, To: 'dana@b.example' })], ME)).toEqual({ to: 'desk@b.example', others: ['lee@b.example', 'boss@b.example'] });
  });
  it('writes to the same person again when nobody has answered', () => {
    expect(answerTo([msg({ From: ME, To: 'dana@b.example' })], ME)).toEqual({ to: 'dana@b.example', others: [] });
    expect(answerTo([msg({ From: ME, To: ME })], ME)).toBeNull();
  });
});

describe('byNewest', () => {
  it('puts an old conversation where its newest email is, once', () => {
    const emails = [{ id: 'followup', threadId: 'october' }, { id: 'b', threadId: 'today' }, { id: 'first', threadId: 'october' }];
    expect(byNewest(emails, new Map([['today', '7']]), '99')).toEqual([{ id: 'october', version: 'followup.99' }, { id: 'today', version: '7' }]);
  });
});
