import { describe, expect, it } from 'vitest';
import { assertViewAllows } from './view-as';

const ask = (path: string, method = 'GET', cookie = 'a=b; spark.view=u1') => () => assertViewAllows(new Request(`https://x.co${path}`, { method, headers: { cookie } }));

describe('looking as someone else', () => {
  it('changes nothing', () => {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) expect(ask('/api/contacts/send', m)).toThrow('only looking');
    expect(ask('/api/live', 'POST')).toThrow();
  });
  it('keeps their own Gmail shut, and anything not listed', () => {
    for (const p of ['/api/mail', '/api/mail/x/chat', '/api/mail/people', '/api/mail/drafts', '/api/shared/x', '/api/shared/x/chat', '/api/tags', '/api/me/picture', '/api/something-new', '/api/contactsx']) expect(ask(p)).toThrow('private');
  });
  it('opens outreach, and can always be stopped', () => {
    for (const p of ['/api/contacts?kind=SPONSOR', '/api/contacts/x/thread', '/api/organizer/stats', '/api/admin/stats', '/api/notices', '/api/files/x']) expect(ask(p)).not.toThrow();
    expect(ask('/api/view', 'DELETE')).not.toThrow();
  });
  it('leaves everyone else alone', () => {
    expect(ask('/api/mail', 'POST', 'other=1')).not.toThrow();
    expect(ask('/api/mail', 'POST', 'spark.view=')).not.toThrow();
  });
});
