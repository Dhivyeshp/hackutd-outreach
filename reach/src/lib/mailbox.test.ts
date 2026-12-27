import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailRowData } from './mailbox';

const api = vi.hoisted(() => vi.fn());
vi.mock('./client-api', () => ({ api }));

const row = (id: string, more: Partial<MailRowData> = {}): MailRowData => ({ id, version: '1', who: 'Dana', to: '', count: 1, subject: id, snippet: '', at: `2026-12-2${id.slice(1)}T12:00:00.000Z`, unread: false, starred: false, place: 'inbox', draft: false, contact: null, ...more });
const flush = () => new Promise((r) => setTimeout(r));

/** Gmail as the server would answer: three emails, and changes that go through when `answer` is called. */
let gmail: MailRowData[];
let answers: { body: { action: string; ids: string[] }; ok: (failed?: string[]) => void; no: (e: Error) => void }[];
let box: typeof import('./mailbox');
const KEY = 'box=inbox';
const shown = () => box.rowsOf(box.cachedPage(KEY)!).filter((r) => box.stillIn(r, 'inbox', '')).map((r) => r.id);

beforeEach(async () => {
  vi.resetModules();
  gmail = [row('t3', { unread: true }), row('t2'), row('t1')];
  answers = [];
  api.mockReset().mockImplementation(async (url: string, init?: { body: { ids: string[]; action: string } }) => {
    if (url.startsWith('/api/mail?')) return { threads: gmail.map(({ id, version }) => ({ id, version })), next: null, counts: { total: gmail.length, unread: gmail.filter((r) => r.unread).length } };
    if (url === '/api/mail/rows') return { rows: gmail.filter((r) => init!.body.ids.includes(r.id)) };
    if (url === '/api/mail/counts') return { total: gmail.length, unread: gmail.filter((r) => r.unread).length };
    return new Promise((ok, no) => answers.push({ body: init!.body, ok: (failed = []) => ok({ failed, why: failed.length ? 'Gmail said no' : null }), no }));
  });
  box = await import('./mailbox');
  await box.loadPage(KEY);
});

describe('tidy', () => {
  it('archives on screen before Gmail has answered, and takes the unread one off the count', async () => {
    const done = box.tidy('archive', [gmail[0]]);
    expect(shown()).toEqual(['t2', 't1']);
    expect(box.cachedPage(KEY)!.counts).toEqual({ total: 2, unread: 0 });
    await flush();
    expect(answers[0].body).toEqual({ action: 'archive', ids: ['t3'] });
    answers[0].ok();
    await done;
    expect(shown()).toEqual(['t2', 't1']);
  });
  it('puts everything back when Gmail refuses', async () => {
    const done = box.tidy('trash', gmail);
    expect(shown()).toEqual([]);
    await flush();
    answers[0].no(new Error('no'));
    await expect(done).rejects.toThrow('no');
    expect(shown()).toEqual(['t3', 't2', 't1']);
    expect(box.cachedPage(KEY)!.counts).toEqual({ total: 3, unread: 1 });
  });
  it('puts back only the ones Gmail refused', async () => {
    const done = box.tidy('trash', gmail);
    await flush();
    answers[0].ok(['t2']);
    await expect(done).rejects.toThrow('1 of 3');
    expect(shown()).toEqual(['t2']);
  });
  it('is not undone by a refresh that was already on its way', async () => {
    const refresh = box.loadPage(KEY);
    const done = box.tidy('archive', [gmail[1]]);
    await refresh;
    expect(shown()).toEqual(['t3', 't1']);
    await flush();
    answers[0].ok();
    await done;
    expect(shown()).toEqual(['t3', 't1']);
  });
  it('keeps the new count when an older answer comes in late', async () => {
    const { checkUnread } = box;
    let late = (_: unknown) => {};
    api.mockImplementationOnce(() => new Promise((ok) => (late = ok)));
    const check = checkUnread();
    const done = box.tidy('read', [gmail[0]]);
    await flush();
    gmail[0] = { ...gmail[0], unread: false, version: '2' };
    answers[0].ok();
    await done;
    late({ total: 3, unread: 1 });
    await check;
    expect(box.cachedPage(KEY)!.counts.unread).toBe(0);
    await box.loadPage(KEY);
    expect(box.cachedPage(KEY)!.counts.unread).toBe(0);
  });
  it('sends nothing for what is already so', async () => {
    await box.tidy('read', [gmail[1]]);
    expect(answers).toEqual([]);
  });
});

describe('untidy', () => {
  it('puts it back in its place, even after the list was refreshed without it', async () => {
    const was = gmail[1];
    const done = box.tidy('trash', [was]);
    await flush();
    answers[0].ok();
    await done;
    gmail = [gmail[0], gmail[2]];
    await box.loadPage(KEY);
    expect(shown()).toEqual(['t3', 't1']);
    const undone = box.untidy('trash', [was]);
    expect(shown()).toEqual(['t3', 't2', 't1']);
    await flush();
    expect(answers[1].body).toEqual({ action: 'restore', ids: ['t2'] });
    answers[1].ok();
    await undone;
  });
  it('waits for what it undoes', async () => {
    const done = box.tidy('spam', [gmail[1]]);
    const undone = box.untidy('spam', [gmail[1]]);
    await flush();
    expect(answers.map((a) => a.body.action)).toEqual(['spam']);
    answers[0].ok();
    await done;
    await flush();
    expect(answers.map((a) => a.body.action)).toEqual(['spam', 'inbox']);
    answers[1].ok();
    await undone;
    expect(shown()).toEqual(['t3', 't2', 't1']);
  });
  it('sends each one back to where it was', async () => {
    const mixed = [gmail[0], { ...gmail[1], place: 'archive' as const }, { ...gmail[2], place: 'spam' as const }];
    void box.untidy('trash', mixed);
    for (let i = 0; i < 3; i++) {
      await flush();
      answers[i].ok();
    }
    expect(answers.map((a) => [a.body.action, a.body.ids[0]])).toEqual([['restore', 't3'], ['untrash', 't2'], ['respam', 't1']]);
  });
});
