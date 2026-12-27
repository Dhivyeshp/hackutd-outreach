import type { User } from '@prisma/client';
import type { gmail_v1 } from 'googleapis';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertSameDraft, dropDraft, slotOf } from './draft-slot';
import { GmailError } from './gmail';
import { headerValue } from './gmail-parse';
import { discardDraft, draftBody, draftsIn, keepDraft, markedDraft, readMark, writable } from './gmail-drafts';

type MessagePart = gmail_v1.Schema$MessagePart;
interface Email { id: string; threadId: string; labelIds: string[]; payload: MessagePart }
const { settings, gmail, box } = vi.hoisted(() => {
  const box = { drafts: new Map<string, { id: string; threadId: string; labelIds: string[]; payload: object }>(), mail: [] as object[], n: 0 };
  return { settings: new Map<string, string>(), box, gmail: { getThread: vi.fn(), listDrafts: vi.fn(), getDraft: vi.fn(), putDraft: vi.fn(), deleteDraft: vi.fn() } };
});
vi.mock('./settings', () => ({
  getSetting: async (k: string) => settings.get(k) ?? null,
  upsertSetting: async (k: string, v: string) => void settings.set(k, v),
  acquireLease: async (name: string) => !settings.has(`lease:${name}`) && !!settings.set(`lease:${name}`, '1'),
}));
vi.mock('./db', () => ({
  prisma: {
    setting: {
      deleteMany: async ({ where }: { where: { key: string } }) => void settings.delete(where.key),
      findFirst: async ({ where }: { where: { key: { startsWith: string }; value: { contains: string } } }) => {
        const hit = [...settings].find(([k, v]) => k.startsWith(where.key.startsWith) && v.includes(where.value.contains));
        return hit ? { key: hit[0], value: hit[1] } : null;
      },
    },
    chatFile: { findMany: async () => [{ id: 'f1', name: 'a.pdf', type: 'application/pdf', size: 5 }] },
  },
}));
vi.mock('./conversation', () => ({ withGmail: (_: unknown, work: (g: typeof gmail) => unknown) => work(gmail) }));

const kim = { id: 'kim', name: 'Kim', email: 'kim@acmutd.co', gmailConnected: true, encryptedRefreshToken: 'x' } as User;
const notFound = () => new GmailError('other', 'Requested entity was not found.');
const b64 = (s: string) => Buffer.from(s).toString('base64url');
const part = (mimeType: string, s: string): MessagePart => ({ mimeType, body: { data: b64(s) } });
const email = (h: Record<string, string>, html: string, more: MessagePart[] = []): Email => ({ id: 'm', threadId: 't', labelIds: ['DRAFT'], payload: { mimeType: 'multipart/alternative', headers: Object.entries({ From: 'Kim <kim@acmutd.co>', ...h }).map(([name, value]) => ({ name, value })), parts: [part('text/plain', 'x'), part('text/html', html), ...more] } });
/** What Gmail makes of the email it is handed. */
function parsed(raw: string): MessagePart {
  const text = Buffer.from(raw, 'base64url').toString();
  const at = text.indexOf('\r\n\r\n');
  const headers = text.slice(0, at).replace(/\r\n /g, ' ').split('\r\n').map((l) => ({ name: l.slice(0, l.indexOf(':')), value: l.slice(l.indexOf(':') + 2) }));
  const [plain, html] = [...text.matchAll(/base64\r\n\r\n([\s\S]*?)\r\n--/g)].map((m) => Buffer.from(m[1], 'base64').toString());
  return { mimeType: 'multipart/alternative', headers, parts: [part('text/plain', plain), part('text/html', html)] };
}
const NEW = 'new.11111111-1111-4111-8111-111111111111';
const body = (o: object) => draftBody.parse({ key: NEW, save: 's1', to: ['zed@z.example'], subject: 'Hi', text: 'Hello *you*', ...o });
const only = () => [...box.drafts.values()][0] as unknown as Email;

beforeEach(() => {
  settings.clear();
  settings.set('gmailScope:kim', 'https://www.googleapis.com/auth/gmail.modify');
  box.drafts.clear();
  box.mail = [];
  Object.values(gmail).forEach((f) => f.mockReset());
  gmail.getDraft.mockImplementation(async (id: string) => box.drafts.get(id) ?? Promise.reject(notFound()));
  gmail.deleteDraft.mockImplementation(async (id: string) => (box.drafts.delete(id) ? undefined : Promise.reject(notFound())));
  gmail.listDrafts.mockImplementation(async () => ({ drafts: [...box.drafts].map(([id, m]) => ({ id, message: { id: m.id } })) }));
  gmail.getThread.mockImplementation(async (t: string) => [...box.mail, ...[...box.drafts.values()].filter((m) => m.threadId === t)]);
  gmail.putDraft.mockImplementation(async (raw: string, { id, threadId }: { id?: string; threadId?: string }) => {
    const draft = id ?? `r-${++box.n}`;
    const version = `v${++box.n}`;
    box.drafts.set(draft, { id: version, threadId: threadId ?? 'd1', labelIds: ['DRAFT'], payload: parsed(raw) });
    return { id: draft, version };
  });
});

describe('keepDraft', () => {
  it('never calls Gmail for someone who has not allowed it', async () => {
    settings.clear();
    await expect(keepDraft(kim, body({}))).rejects.toMatchObject({ code: 'E_GMAIL_SCOPE' });
    await expect(draftsIn(kim, 't')).rejects.toMatchObject({ code: 'E_GMAIL_SCOPE' });
    await expect(keepDraft({ ...kim, encryptedRefreshToken: null }, body({}))).rejects.toMatchObject({ code: 'E_GMAIL_NOT_CONNECTED' });
    Object.values(gmail).forEach((f) => expect(f).not.toHaveBeenCalled());
  });
  it('writes over its own draft', async () => {
    await keepDraft(kim, body({}));
    await keepDraft(kim, body({ base: 's1', save: 's2', text: 'More' }));
    expect(box.drafts.size).toBe(1);
    expect(readMark(only())).toMatchObject({ key: NEW, save: 's2', text: 'More' });
  });
  it('knows a save it never heard back about, even when only Gmail does', async () => {
    await keepDraft(kim, body({}));
    await keepDraft(kim, body({ tried: ['s1'], save: 's2' }));
    settings.delete(`draft:kim:${NEW}`);
    await keepDraft(kim, body({ tried: ['s2'], save: 's3' }));
    expect(box.drafts.size).toBe(1);
  });
  it('leaves a draft alone that was changed in another window or in Gmail, unless told to', async () => {
    await keepDraft(kim, body({}));
    await keepDraft(kim, body({ base: 's1', save: 'other' }));
    await expect(keepDraft(kim, body({ base: 's1', save: 's2' }))).rejects.toMatchObject({ code: 'E_DRAFT_CHANGED' });
    only().id = 'changed-on-a-phone';
    await expect(keepDraft(kim, body({ base: 'other', save: 's2' }))).rejects.toMatchObject({ code: 'E_DRAFT_CHANGED' });
    expect(gmail.putDraft).toHaveBeenCalledTimes(2);
    await keepDraft(kim, body({ base: 'other', save: 's3', force: true }));
    expect(box.drafts.size).toBe(1);
  });
  it('does not make a new one when it was sent or deleted elsewhere', async () => {
    await keepDraft(kim, body({}));
    box.drafts.clear();
    await expect(keepDraft(kim, body({ base: 's1', save: 's2' }))).rejects.toMatchObject({ code: 'E_DRAFT_GONE' });
    await keepDraft(kim, body({ save: 's3', force: true }));
    expect(box.drafts.size).toBe(1);
  });
  it('lets go of the draft when Gmail says no, and remembers a missing permission', async () => {
    gmail.putDraft.mockRejectedValue(new GmailError('other', 'Request had insufficient authentication scopes.'));
    await expect(keepDraft(kim, body({}))).rejects.toMatchObject({ code: 'E_GMAIL_SCOPE' });
    expect([...settings]).toEqual([['gmailScope:kim', '']]);
  });
  it('puts a reply in its conversation, to whoever wrote last', async () => {
    box.mail = [{ ...email({ From: 'Dana <dana@b.example>', To: 'kim@acmutd.co', Subject: 'Gold', 'Message-ID': '<1@b>' }, ''), labelIds: ['INBOX'] }];
    await keepDraft(kim, body({ key: 'mail.t9', to: [], subject: '' }));
    expect(['To', 'Subject', 'In-Reply-To'].map((h) => headerValue(only().payload, h))).toEqual(['dana@b.example', 'Re: Gold', '<1@b>']);
    expect(only().threadId).toBe('t9');
  });
});

describe('opening', () => {
  it('gives back exactly what was typed, with the files and the forwarded email', async () => {
    const text = '  Hi,\n\n\n- *one*\n[x](y.example/a_b) \n\n& <b>é</b> 🎉\n';
    await keepDraft(kim, body({ text, cc: ['amy@y.example'], files: [{ id: 'f1', name: 'a.pdf' }, { id: 'f2', name: 'b.pdf' }], forward: { id: 'x1', from: 'Dana', files: [] } }));
    expect(only().payload.parts![1].body!.data && Buffer.from(only().payload.parts![1].body!.data!, 'base64url').toString()).toMatch(/Not in this draft: a\.pdf, b\.pdf, the email from Dana/);
    settings.delete(`draft:kim:${NEW}`);
    expect(await draftsIn(kim, 'd1')).toMatchObject([{ key: NEW, base: 's1', text, to: ['zed@z.example'], cc: ['amy@y.example'], lost: ['b.pdf'], files: [{ id: 'f1' }], forward: { id: 'x1' } }]);
    expect(await slotOf('kim', NEW)).toMatchObject({ save: 's1', id: [...box.drafts.keys()][0] });
  });
  it('gives a draft from Gmail the same id every time, and saves into it', async () => {
    box.drafts.set('r-7', { ...email({ To: 'zed@z.example', Subject: 'S' }, '<div dir="ltr">Hey</div>'), threadId: 'd7' });
    const [a] = await draftsIn(kim, 'd7');
    settings.delete(`draft:kim:${a.key}`);
    const [b] = await draftsIn(kim, 'd7');
    expect(a).toEqual(b);
    await keepDraft(kim, body({ key: a.key, base: a.base }));
    expect([...box.drafts.keys()]).toEqual(['r-7']);
  });
  it('makes a window with the older one notice', async () => {
    await keepDraft(kim, body({}));
    only().id = 'changed-in-gmail';
    const [d] = await draftsIn(kim, 'd1');
    expect(d.base).toBe('gchanged-in-gmail');
    await expect(keepDraft(kim, body({ base: 's1', save: 's2' }))).rejects.toMatchObject({ code: 'E_DRAFT_CHANGED' });
  });
  it('is not taken for ours once anything in it was changed', () => {
    const d = body({});
    const m = markedDraft(d);
    const as = (text: string, html: string, more: MessagePart[] = []): Email => ({ ...email({}, ''), payload: { headers: [{ name: 'X-Spark-Draft', value: m.mark }], parts: [part('text/plain', text), part('text/html', html), ...more] } });
    expect(readMark(as(`${m.text}\r\n`, `${m.html}\r\n`))?.text).toBe(d.text);
    expect(readMark(as(`${m.text}!`, m.html.replace('you', 'me')))).toBeNull();
    expect(readMark(as(m.text, m.html, [{ filename: 'a.pdf', mimeType: 'application/pdf' }]))).toBeNull();
  });
  it('leaves drafts to Gmail that have more than SPARK can write', () => {
    const real = [{ ...email({ From: 'Dana <dana@b.example>', To: 'kim@acmutd.co', Subject: 'Gold' }, ''), labelIds: ['INBOX'] }];
    const ok = { To: 'Dana <dana@b.example>', Subject: 'Re: Gold' };
    expect(writable(email(ok, '<div>Yes</div>'), real, kim.email)).toMatchObject({ to: ['dana@b.example'], text: 'Yes' });
    for (const m of [
      email({ ...ok, To: 'someone@else.example' }, '<div>Yes</div>'),
      email({ ...ok, Subject: 'Fwd: Gold' }, '<div>Yes</div>'),
      email({ ...ok, Cc: 'half-an-address' }, '<div>Yes</div>'),
      email({ ...ok, From: 'other@alias.example' }, '<div>Yes</div>'),
      email(ok, '<div>Yes</div>', [{ filename: 'a.pdf', mimeType: 'application/pdf', body: { attachmentId: 'a' } }]),
      email(ok, '<h1>Yes</h1>'),
    ]) expect(writable(m, real, kim.email)).toBeNull();
  });
});

describe('when it is sent or thrown away', () => {
  it('stops when the draft was sent, deleted or changed elsewhere', async () => {
    const check = (base?: string) => assertSameDraft('kim', gmail, NEW, base);
    await check();
    await expect(check('s1')).rejects.toMatchObject({ code: 'E_DRAFT_GONE' });
    await keepDraft(kim, body({}));
    await check('s1');
    await expect(check('s0')).rejects.toMatchObject({ code: 'E_DRAFT_CHANGED' });
    gmail.getDraft.mockRejectedValueOnce(new GmailError('transient', 'Backend Error'));
    await check('s1');
    box.drafts.clear();
    await expect(check('s1')).rejects.toMatchObject({ code: 'E_DRAFT_GONE' });
  });
  it('deletes it, tries twice, and says when it is still there', async () => {
    await keepDraft(kim, body({}));
    gmail.deleteDraft.mockRejectedValueOnce(new GmailError('transient', 'Backend Error'));
    expect([await dropDraft('kim', gmail, NEW), box.drafts.size, await slotOf('kim', NEW)]).toEqual([true, 0, null]);
    expect(await dropDraft('kim', gmail, NEW)).toBe(true);
    await keepDraft(kim, body({}));
    gmail.deleteDraft.mockRejectedValue(new GmailError('transient', 'Backend Error'));
    expect([await dropDraft('kim', gmail, NEW), box.drafts.size]).toEqual([false, 1]);
  });
  it('discards only the one they were looking at', async () => {
    await keepDraft(kim, body({}));
    const [id, { id: version }] = [...box.drafts][0];
    await expect(discardDraft(kim, { id, version: 'older' })).rejects.toMatchObject({ code: 'E_DRAFT_CHANGED' });
    await expect(discardDraft(kim, { key: NEW, base: 'older' })).rejects.toMatchObject({ code: 'E_DRAFT_CHANGED' });
    expect(box.drafts.size).toBe(1);
    await discardDraft(kim, { id, version });
    expect([box.drafts.size, await slotOf('kim', NEW)]).toEqual([0, null]);
    await discardDraft(kim, { key: NEW, base: 's1' });
  });
});
