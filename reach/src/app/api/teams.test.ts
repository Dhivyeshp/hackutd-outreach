import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Kind } from '@/lib/kind';

/** The routes run for real against this pretend database, so what is tested is who gets what, not how the query is written. */
const db = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const state = { me: {} as Row, users: [] as Row[], contacts: [] as Row[], sheets: [] as { id: string; name: string; kind: string; holds: string[] }[], notices: [] as Row[], writes: [] as { model: string; method: string; args: Row }[], reads: 0 };
  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, want]) => {
      if (want === undefined) return true;
      if (key === 'AND') return [want].flat().every((w) => matches(row, w as Row));
      // Prisma drops an empty filter inside OR, and an OR left with nothing matches nothing.
      if (key === 'OR') return (want as Row[]).filter((w) => Object.keys(w).length).some((w) => matches(row, w));
      if (key === 'NOT') return !matches(row, want as Row);
      const has = row[key];
      if (want === null || typeof want !== 'object') return has === want;
      const w = want as Row;
      if ('some' in w) return (has as Row[]).some((r) => matches(r, w.some as Row));
      if ('none' in w) return !(has as Row[]).some((r) => matches(r, w.none as Row));
      if ('contains' in w) return String(has).toLowerCase().includes(String(w.contains).toLowerCase());
      if ('equals' in w) return String(has).toLowerCase() === String(w.equals).toLowerCase();
      if ('is' in w) return !!has && matches(has as Row, w.is as Row);
      if ('has' in w) return (has as unknown[]).includes(w.has);
      if ('in' in w) return (w.in as unknown[]).includes(has);
      if ('notIn' in w) return !(w.notIn as unknown[]).includes(has);
      if ('not' in w) return has !== w.not;
      if (has && typeof has === 'object') return matches(has as Row, w);
      throw new Error(`the pretend database can't filter ${key} by ${JSON.stringify(want)}`);
    });
  const rowsOf = (model: string): Row[] => {
    const of = (id: unknown) => state.notices.filter((n) => n.contactId === id);
    if (model === 'user') return state.users.map((u) => ({ ...u, contacts: state.contacts.filter((c) => c.assignedToId === u.id) }));
    if (model === 'contact') return state.contacts.map((c) => ({ ...c, notices: of(c.id), sheets: state.sheets.filter((s) => s.holds.includes(c.id as string)).map((s) => ({ sheetId: s.id })), assignedTo: state.users.find((u) => u.id === c.assignedToId) ?? null, _count: { comments: 0 } }));
    if (model === 'notice') return state.notices.map((n) => ({ ...n, contact: state.contacts.find((c) => c.id === n.contactId), comment: { body: 'hi', createdAt: new Date(), author: null } }));
    if (model === 'sheet') return state.sheets.map((s) => ({ ...s, contacts: s.holds.map((id) => ({ contact: state.contacts.find((c) => c.id === id) })) }));
    return [];
  };
  const READS = ['findMany', 'findFirst', 'findUnique', 'findUniqueOrThrow', 'count', 'groupBy'];
  const run = (model: string, method: string, args: Row = {}) => {
    const found = rowsOf(model).filter((r) => matches(r, args.where as Row));
    if (READS.includes(method)) state.reads++;
    else state.writes.push({ model, method, args });
    if (method === 'findMany' && model === 'sheet') {
      const counted = (args.select as { _count: { select: { contacts: { where: Row } } } })._count.select.contacts.where;
      return found.map((s) => ({ ...s, _count: { contacts: (s.contacts as Row[]).filter((c) => matches(c, counted)).length } }));
    }
    if (method === 'findMany') return found;
    if (method === 'findFirst' || method.startsWith('findUnique')) return found[0] ?? null;
    if (method === 'count') return found.length;
    if (method === 'groupBy') return [...new Set(found.map((r) => JSON.stringify((args.by as string[]).map((k) => r[k]))))].map((key) => ({ ...Object.fromEntries((args.by as string[]).map((k, i) => [k, JSON.parse(key)[i]])), _count: { _all: found.filter((r) => JSON.stringify((args.by as string[]).map((k) => r[k])) === key).length } }));
    return { id: 'new', count: method === 'createMany' ? (args.data as Row[]).length : found.length };
  };
  const prisma: unknown = new Proxy({}, {
    get: (_, model: string) => {
      if (model === '$transaction') return (work: unknown) => (typeof work === 'function' ? work(prisma) : Promise.all(work as Promise<unknown>[]));
      return new Proxy({}, { get: (_m, method: string) => async (args?: Row) => run(model, method, args) });
    },
  });
  return { state, prisma };
});
vi.mock('next/server', async (real) => ({ ...(await real<typeof import('next/server')>()), after: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: db.prisma }));
vi.mock('@/lib/auth', async () => {
  const { HttpError } = await import('@/lib/http');
  return {
    requireUser: async () => db.state.me,
    requireAdmin: async () => {
      if (db.state.me.role !== 'ADMIN') throw new HttpError(403, 'Admin only');
      return db.state.me;
    },
  };
});
const campaign = { id: 'default', subject: 'Hi', body: 'Hi', htmlBody: null, active: true, allowNonValid: true, maxPerOrganizer: 100, needsApproval: true, footer: false, mailingAddress: '', abEnabled: false, abPercentB: 50, bSubject: null, bBody: null, bHtmlBody: null, followUpBody: '' };
vi.mock('@/lib/engine', () => ({ getCampaign: async () => campaign, starterFor: async () => campaign, runSendTick: vi.fn(), sendTestEmail: vi.fn(), setKindPaused: vi.fn(), pauseEveryone: vi.fn(), pauseUser: vi.fn() }));
vi.mock('@/lib/mx', () => ({ checkDomains: async () => new Map(), domainOf: (e: string) => e.split('@')[1] }));

const person = (id: string, teams: Kind[], leads: Kind[] = [], role = 'ORGANIZER') => ({ id, email: `${id}@example.org`, name: id, role, teams, leads, disabled: false, paused: false, pausedReason: null, pausedKinds: [], gmailConnected: true, encryptedRefreshToken: 'x', timezone: 'America/Chicago', senderTitle: 'Organizer', dailyCap: 100, rampEnabled: false, firstSendAt: null });
const admin = person('admin', [], [], 'ADMIN');
const mark = person('mark', ['FACULTY']);
const mara = person('mara', ['FACULTY'], ['FACULTY']);
const ian = person('ian', ['SPONSOR']);
const iris = person('iris', ['SPONSOR'], ['SPONSOR']);
const newbie = person('newbie', []);
const lola = person('lola', ['LOGISTICS'], ['LOGISTICS']);
const cory = person('cory', ['LOGISTICS']);
const contact = (id: string, kind: Kind, assignedToId: string | null) => ({ id, kind, assignedToId, email: `${id}@example.com`, name: id, company: '', uni: '', title: '', department: '', notes: '', pocName: '', status: 'PENDING', stage: 'NEW', verification: 'VALID', batchId: null, variant: null, gmailThreadId: null, sentAt: null, followUps: 0 });

beforeEach(() => {
  Object.assign(db.state, {
    users: [admin, mark, mara, ian, iris, newbie],
    // Mark still has an Industry contact from before the split.
    contacts: [contact('prof', 'FACULTY', 'mark'), contact('acme', 'SPONSOR', 'ian'), contact('left', 'SPONSOR', 'mark'), contact('free', 'SPONSOR', null)],
    sheets: [],
    notices: [
      { id: 'n1', contactId: 'acme', userId: 'mark', tagged: true, readAt: null },
      { id: 'n2', contactId: 'prof', userId: 'ian', tagged: true, readAt: null },
      { id: 'n3', contactId: 'prof', userId: 'mark', tagged: false, readAt: null },
    ],
    writes: [],
    reads: 0,
  });
});

type Route = (req: Request, ctx?: never) => Promise<Response>;
async function call(who: object, route: unknown, path: string, body?: unknown, method = body ? 'POST' : 'GET', id?: string) {
  db.state.me = who as Record<string, unknown>;
  const req = new Request(`http://localhost${path}`, { method, ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const res = await (route as Route)(req, { params: Promise.resolve({ id }) } as never);
  const json = await res.json();
  return { status: res.status, data: json.data, error: json.error as string };
}
const activity = await import('./activity/route');
const contacts = await import('./contacts/route');
const contactAct = await import('./contacts/[id]/route');
const send = await import('./contacts/send/route');
const thread = await import('./contacts/[id]/thread/route');
const chat = await import('./contacts/[id]/chat/route');
const draft = await import('./contacts/[id]/draft/route');
const answer = await import('./contacts/[id]/send/route');
const notices = await import('./notices/route');
const stats = await import('./organizer/stats/route');
const actions = await import('./organizer/actions/route');
const drafts = await import('./organizer/drafts/route');
const assign = await import('./admin/assign/route');
const importer = await import('./admin/contacts/import/route');
const check = await import('./admin/contacts/check/route');
const organize = await import('./admin/contacts/organize/route');
const results = await import('./admin/stats/route');
const template = await import('./admin/template/route');
const approvals = await import('./admin/approvals/route');
const organizers = await import('./admin/organizers/route');
const starters = await import('./admin/starters/route');

/** Every route that takes a team. */
const BY_KIND: [string, (who: object, kind?: Kind) => ReturnType<typeof call>][] = [
  ...([['activity', activity], ['contacts', contacts], ['notices', notices], ['stats', stats], ['drafts', drafts]] as const).map(([name, r]): [string, (who: object, kind?: Kind) => ReturnType<typeof call>] => [name, (who, kind) => call(who, r.GET, `/${name}${kind ? `?kind=${kind}` : ''}`)]),
  ['send', (who, kind) => call(who, send.POST, '/send', { kind, ids: ['acme', 'prof'] })],
  ['pause', (who, kind) => call(who, actions.POST, '/actions', { kind, action: 'pause' })],
  ['decide on drafts', (who, kind) => call(who, drafts.POST, '/drafts', { kind, ids: ['acme', 'prof'], decision: 'skip' })],
];

describe('one team', () => {
  it.each(BY_KIND)('%s opens for your own team and refuses the other', async (_name, go) => {
    expect((await go(mark, 'FACULTY')).status).toBe(200);
    Object.assign(db.state, { reads: 0, writes: [] });
    expect(await go(mark, 'SPONSOR')).toMatchObject({ status: 403, error: expect.stringContaining('Industry') });
    // Leaving the team out means Marketing, which is no way in for Industry.
    expect((await go(ian)).status).toBe(403);
    expect([db.state.reads, db.state.writes]).toEqual([0, []]);
  });
  it.each(BY_KIND)('%s refuses someone on no team', async (_name, go) => {
    for (const kind of [undefined, 'FACULTY', 'SPONSOR'] as const) expect((await go(newbie, kind)).status).toBe(403);
    expect([db.state.reads, db.state.writes]).toEqual([0, []]);
  });
  it.each(BY_KIND)('%s opens both for an admin', async (_name, go) => {
    for (const kind of ['FACULTY', 'SPONSOR'] as const) expect((await go(admin, kind)).status).toBe(200);
  });
  it('gives an admin every contact of both teams', async () => {
    const ids = async (kind: Kind) => (await call(admin, contacts.GET, `/contacts?kind=${kind}`)).data.rows.map((r: { id: string }) => r.id);
    expect([await ids('FACULTY'), await ids('SPONSOR')]).toEqual([['prof'], ['acme', 'left', 'free']]);
  });
  it.each([['results', results.GET], ['template', template.GET], ['approvals', approvals.GET]] as const)('%s is for that team\'s lead', async (name, get) => {
    const go = async (who: object, kind?: Kind) => (await call(who, get, `/${name}${kind ? `?kind=${kind}` : ''}`)).status;
    expect([await go(iris, 'SPONSOR'), await go(iris, 'FACULTY'), await go(iris), await go(ian, 'SPONSOR')]).toEqual([200, 403, 403, 403]);
  });
  it('keeps a lead from importing, checking or sharing out for the other team', async () => {
    const csv = 'email\nx@example.com';
    expect((await call(iris, importer.POST, '/import', { sheet: 'Fall', csv, mapping: { email: 'email' } })).status).toBe(403);
    expect((await call(iris, organize.POST, '/organize', { csv, kind: 'FACULTY' })).status).toBe(403);
    expect((await call(iris, check.POST, '/check', { dryRun: true })).status).toBe(403);
    expect((await call(iris, assign.POST, '/assign', {})).status).toBe(403);
  });
});

describe('one contact', () => {
  const opens = async (who: object, id: string) => [(await call(who, thread.GET, '/thread', undefined, 'GET', id)).status, (await call(who, chat.GET, '/chat', undefined, 'GET', id)).status];
  it('stays closed to the other team, even when tagged or still its POC', async () => {
    expect(await opens(mark, 'acme')).toEqual([404, 404]);
    expect(await opens(mark, 'left')).toEqual([404, 404]);
    expect(await opens(mark, 'prof')).toEqual([200, 200]);
    expect(await opens(admin, 'acme')).toEqual([200, 200]);
  });
  it('opens for a teammate only when tagged', async () => {
    const other = person('mina', ['FACULTY']);
    expect(await opens(other, 'prof')).toEqual([404, 404]);
    db.state.notices.push({ id: 'n4', contactId: 'prof', userId: 'mina', tagged: true, readAt: null });
    expect(await opens(other, 'prof')).toEqual([200, 200]);
  });
  it('cannot be written to, sorted or edited by a POC who left the team', async () => {
    db.state.contacts.find((c) => c.id === 'left')!.status = 'REPLIED';
    expect((await call(mark, draft.POST, '/draft', undefined, 'POST', 'left')).status).toBe(403);
    expect((await call(mark, answer.POST, '/send', { type: 'reply', text: 'x', lastId: 'x' }, 'POST', 'left')).status).toBe(403);
    expect((await call(mark, contactAct.POST, '/left', { action: 'answered' }, 'POST', 'left')).status).toBe(409);
    expect((await call(mark, contacts.PATCH, '/contacts', { ids: ['left'], notes: 'x' }, 'PATCH')).data.updated).toBe(0);
    expect((await call(mark, activity.POST, '/activity', { action: 'cancel', ids: ['left'] })).data.updated).toBe(0);
  });
  it('is not counted or listed from another team', async () => {
    expect((await call(mark, notices.GET, '/notices?kind=FACULTY')).data.waiting).toBe(1);
    expect((await call(mark, stats.GET, '/stats?kind=FACULTY')).data.chats.map((c: { id: string }) => c.id)).toEqual(['prof']);
  });
});

describe('team chat', () => {
  it('offers and tells only the contact\'s team and admins', async () => {
    const names = (await call(ian, chat.GET, '/chat', undefined, 'GET', 'acme')).data.people.map((p: { id: string }) => p.id);
    expect(names).toEqual(['admin', 'ian', 'iris']);
    db.state.writes = [];
    await call(iris, chat.POST, '/chat', { body: 'hey @mark @newbie @admin' }, 'POST', 'acme');
    const made = db.state.writes.find((w) => w.model === 'comment')!.args.data as { notices: { create: { userId: string; tagged: boolean }[] } };
    expect(made.notices.create.map((n) => [n.userId, n.tagged])).toEqual([['admin', true], ['ian', false]]);
  });
  it('does not tell a POC who left the team', async () => {
    await call(iris, chat.POST, '/chat', { body: 'anyone?' }, 'POST', 'left');
    expect(db.state.writes.find((w) => w.model === 'comment')!.args.data).toMatchObject({ notices: { create: [] } });
  });
});

describe('choosing a POC', () => {
  const give = (who: object, ids: string[], assignedToId: string) => call(who, contacts.PATCH, '/contacts', { ids, assignedToId }, 'PATCH');
  it('refuses someone from the other team or on none, for leads and admins alike', async () => {
    for (const who of [iris, admin]) for (const to of ['mark', 'newbie']) expect(await give(who, ['acme'], to)).toMatchObject({ status: 400, error: expect.stringContaining('not on the Industry team') });
    expect(db.state.writes).toEqual([]);
  });
  it('allows the team and admins', async () => {
    for (const to of ['iris', 'admin']) expect((await give(iris, ['acme'], to)).status).toBe(200);
  });
  it('offers the team, and marks a POC who has left it', async () => {
    const { people } = (await call(iris, contacts.GET, '/contacts?kind=SPONSOR')).data as { people: { id: string; onTeam: boolean }[] };
    expect(people.map((p) => [p.id, p.onTeam])).toEqual([['admin', true], ['mark', false], ['ian', true], ['iris', true]]);
  });
  it('shares out among the team only', async () => {
    expect((await call(iris, assign.POST, '/assign', { kind: 'SPONSOR', userIds: ['mark', 'newbie'] })).status).toBe(400);
    expect((await call(iris, assign.POST, '/assign', { kind: 'SPONSOR', userIds: ['mark', 'ian'] })).data.assigned).toBe(1);
    expect(db.state.writes.map((w) => w.args.data)).toEqual([{ assignedToId: 'ian' }]);
  });
  it('imports the rest of the sheet when one name is not on the team', async () => {
    const res = await call(iris, importer.POST, '/import', { kind: 'SPONSOR', sheet: 'Fall', csv: 'email,poc\na@example.com,Mark\nb@example.com,Ian', mapping: { email: 'email', poc: 'poc' }, owners: { Mark: 'mark', Ian: 'ian' } });
    expect(res).toMatchObject({ status: 200, data: { summary: { imported: 2, notOnTeam: ['Mark'] } } });
    expect((db.state.writes[0].args.data as { pocName: string; assignedToId: string | null }[]).map((c) => [c.pocName, c.assignedToId])).toEqual([['Mark', null], ['Ian', 'ian']]);
  });
});

describe('sheets', () => {
  type Seen = { rows: { id: string }[]; sheets: { id: string; name: string; count: number }[] };
  const open = async (who: object, kind: Kind, sheet = '') => {
    const d = (await call(who, contacts.GET, `/contacts?kind=${kind}&sheet=${sheet}`)).data as unknown as Seen;
    return { rows: d.rows.map((r) => r.id), tabs: d.sheets.map((s) => `${s.name} ${s.count}`) };
  };
  beforeEach(() => {
    db.state.sheets = [
      { id: 's1', name: 'Fall', kind: 'SPONSOR', holds: ['acme'] },
      { id: 's2', name: 'Spring', kind: 'SPONSOR', holds: ['acme', 'left'] },
    ];
  });
  it('shows one sheet at a time, all of them, or what came before', async () => {
    const tabs = ['Earlier imports 1', 'Fall 1', 'Spring 2'];
    expect(await open(iris, 'SPONSOR')).toEqual({ rows: ['acme', 'left', 'free'], tabs });
    expect(await open(iris, 'SPONSOR', 's2')).toEqual({ rows: ['acme', 'left'], tabs });
    expect(await open(iris, 'SPONSOR', 'none')).toEqual({ rows: ['free'], tabs });
  });
  it('shows an organizer only sheets with their own contacts, and nobody the other team', async () => {
    db.state.sheets[1].holds = ['left'];
    expect(await open(ian, 'SPONSOR')).toEqual({ rows: ['acme'], tabs: ['Fall 1'] });
    expect(await open(ian, 'SPONSOR', 's2')).toEqual({ rows: [], tabs: ['Fall 1'] });
    expect(await open(mark, 'FACULTY', 's1')).toEqual({ rows: [], tabs: [] });
  });
  const bring = (sheet: string) => call(iris, importer.POST, '/import', { kind: 'SPONSOR', sheet, csv: 'email\nacme@example.com\nprof@example.com', mapping: { email: 'email' } });
  it('adds to the sheet of the same name, including contacts already here but not the other team\'s', async () => {
    db.state.contacts.forEach((c) => (c.email = `${c.id}@example.com`));
    expect((await bring('fall ')).data).toMatchObject({ sheetId: 's1' });
    expect(db.state.writes.filter((w) => w.model === 'sheet')).toEqual([]);
    expect(db.state.writes.find((w) => w.model === 'sheetContact')!.args.data).toEqual([{ sheetId: 's1', contactId: 'acme' }]);
    expect((await bring(' ')).status).toBe(400);
  });
});

describe('Logistics', () => {
  beforeEach(() => {
    db.state.users.push(lola, cory);
    db.state.contacts.push({ ...contact('taco', 'LOGISTICS', 'cory'), company: 'Taco Stand', category: 'FOOD' }, { ...contact('phone', 'LOGISTICS', 'cory'), email: null, company: 'Halal Place', category: 'FOOD' } as never);
  });
  const patch = (who: object, id: string, fields: object) => call(who, contacts.PATCH, '/contacts', { ids: [id], ...fields }, 'PATCH');
  const add = (who: object, body: object) => call(who, contacts.POST, '/contacts', { category: 'FOOD', company: 'New Place', ...body });

  it('keeps its vendors from the other teams, and theirs from it', async () => {
    for (const who of [mark, mara, ian, iris]) {
      expect((await call(who, contacts.GET, '/contacts?kind=LOGISTICS')).status).toBe(403);
      expect((await call(who, thread.GET, '/thread', undefined, 'GET', 'taco')).status).toBe(404);
      expect((await call(who, starters.GET, '/starters')).status).toBe(403);
      expect((await add(who, {})).status).toBe(403);
      expect((await call(who, contactAct.POST, '/act', { action: 'called' }, 'POST', 'taco')).status).toBe(404);
    }
    expect((await call(lola, contacts.GET, '/contacts?kind=SPONSOR')).status).toBe(403);
    expect((await call(cory, starters.GET, '/starters')).status).toBe(403);
    expect((await call(lola, starters.GET, '/starters')).status).toBe(200);
    expect(db.state.writes).toEqual([]);
  });
  it('has no way into the automatic queue, not even for a super admin', async () => {
    for (const who of [lola, admin]) expect((await call(who, send.POST, '/send', { kind: 'LOGISTICS', ids: ['taco'], dryRun: false })).status).toBe(409);
    expect((await call(admin, results.POST, '/stats', { action: 'resume_team', kind: 'LOGISTICS' })).status).toBe(400);
    expect((await call(cory, drafts.GET, '/drafts?kind=LOGISTICS')).status).not.toBe(200);
    expect(db.state.writes).toEqual([]);
  });
  it('asks a lead for a yes, and says nothing went out', async () => {
    const res = await call(cory, send.POST, '/send', { kind: 'LOGISTICS', ids: ['taco', 'phone'], dryRun: false });
    expect(res).toMatchObject({ status: 200, data: { needsApproval: true } });
    const moved = db.state.writes.filter((w) => w.model === 'contact').map((w) => [(w.args.where as { id: { in: string[] } }).id.in, (w.args.data as { status: string }).status]);
    expect(moved.filter(([ids]) => ids.length)).toEqual([[['taco'], 'IN_REVIEW']]);
  });
  it('writes vendor details on vendors only', async () => {
    expect((await patch(cory, 'taco', { quote: '$9', checks: ['portions'] })).status).toBe(200);
    db.state.writes = [];
    await patch(ian, 'acme', { quote: '$9' });
    expect(db.state.writes.map((w) => (w.args.where as { AND: object[] }).AND[1])).toEqual([{ id: { in: ['acme'] }, kind: 'LOGISTICS' }]);
    expect((await patch(cory, 'taco', { checks: ['made up'] })).status).toBe(400);
  });
  it('leaves emailed people out when many go back to Not contacted, not when it is one person', async () => {
    const wheres = () => JSON.stringify(db.state.writes.map((w) => w.args.where));
    db.state.writes = [];
    await call(ian, contacts.PATCH, '/contacts', { ids: ['acme', 'other'], stage: 'NEW' }, 'PATCH');
    expect(wheres()).toContain('"sentAt":null');
    db.state.writes = [];
    await call(ian, contacts.PATCH, '/contacts', { ids: ['acme'], stage: 'NEW' }, 'PATCH');
    await call(ian, contacts.PATCH, '/contacts', { ids: ['acme', 'other'], stage: 'GHOSTED' }, 'PATCH');
    expect(wheres()).not.toContain('sentAt');
  });
  it('adds a vendor by hand once, and never takes over an address another team has', async () => {
    expect((await add(cory, {})).status).toBe(201);
    expect((await add(cory, { company: 'taco stand' })).status).toBe(409);
    const taken = await add(cory, { email: 'ACME@example.com' });
    expect(taken.status).toBe(409);
    expect(taken.error).not.toMatch(/Industry|Marketing/);
    expect((await call(cory, contactAct.POST, '/act', { action: 'email', email: 'acme@example.com' }, 'POST', 'phone')).status).toBe(409);
  });
  it('notes a call in the team chat', async () => {
    expect((await call(cory, contactAct.POST, '/act', { action: 'called', note: 'Call back Monday' }, 'POST', 'phone')).status).toBe(200);
    expect(db.state.writes.find((w) => w.model === 'comment')!.args.data).toMatchObject({ contactId: 'phone', authorId: 'cory', body: 'Called them. Call back Monday' });
  });
  it('says who at Industry has the same company, and nothing else about it', async () => {
    db.state.contacts.push({ ...contact('dup', 'SPONSOR', 'ian'), company: 'Taco Stand, Inc.', notes: 'secret note' });
    const res = await call(cory, thread.GET, '/thread', undefined, 'GET', 'taco');
    expect(res).toMatchObject({ status: 200, data: { vendor: { overlap: { company: 'Taco Stand, Inc.', poc: 'ian' }, first: { allowed: false } } } });
    expect(JSON.stringify(res.data)).not.toMatch(/secret note|dup@/);
    expect((await call(cory, thread.GET, '/thread', undefined, 'GET', 'phone')).data.vendor.first).toBeNull();
  });
});

describe('the Team page', () => {
  const change = async (id: string, fields: object) => {
    db.state.writes = [];
    const { status } = await call(admin, organizers.PATCH, '/organizers', { id, ...fields }, 'PATCH');
    return { status, data: db.state.writes[0]?.args.data };
  };
  it('keeps leads within teams', async () => {
    expect((await change('iris', { teams: ['FACULTY'] })).data).toEqual({ teams: ['FACULTY'], leads: [] });
    expect((await change('mark', { leads: ['SPONSOR'] })).data).toEqual({ teams: ['FACULTY', 'SPONSOR'], leads: ['SPONSOR'] });
    expect((await change('mark', { role: 'ORGANIZER', teams: ['FACULTY'], leads: ['SPONSOR'] })).data).toEqual({ role: 'ORGANIZER', teams: ['FACULTY'], leads: [] });
    expect((await change('mark', { dailyCap: 5 })).data).toEqual({ dailyCap: 5 });
  });
  it('needs a team or Admin to invite someone', async () => {
    const invite = (body: object) => call(admin, organizers.POST, '/organizers', { email: 'new@acmutd.co', ...body });
    expect((await invite({})).status).toBe(400);
    expect(db.state.writes).toEqual([]);
    expect((await invite({ teams: ['SPONSOR'] })).status).toBe(201);
    expect((await invite({ role: 'ADMIN' })).status).toBe(201);
    expect(db.state.writes.map((w) => w.args.create)).toMatchObject([{ role: 'ORGANIZER', teams: ['SPONSOR'], leads: [] }, { role: 'ADMIN', teams: [], leads: [] }]);
  });
  it('shows a lead only the people on their team', async () => {
    const list = (await call(iris, organizers.GET, '/organizers')).data as { id: string }[];
    expect(list.map((p) => p.id)).toEqual(['admin', 'ian', 'iris']);
    expect((await call(ian, organizers.GET, '/organizers')).status).toBe(403);
  });
  describe('for a lead', () => {
    const both = person('both', ['FACULTY', 'SPONSOR']);
    const boss = person('boss', ['SPONSOR'], ['SPONSOR']);
    const gone = { ...person('gone', ['SPONSOR']), disabled: true };
    beforeEach(() => db.state.users.push(both, boss, gone));
    const patch = async (id: string, fields: object, who: object = iris) => {
      db.state.writes = [];
      const { status } = await call(who, organizers.PATCH, '/organizers', { id, ...fields }, 'PATCH');
      return [status, db.state.writes[0]?.args.data];
    };
    const invite = async (email: string, body: object, who: object = iris) => {
      db.state.writes = [];
      const { status } = await call(who, organizers.POST, '/organizers', { email, ...body });
      return [status, db.state.writes[0]?.method, db.state.writes[0]?.args.data];
    };
    it('runs the organizers on their team', async () => {
      expect(await patch('ian', { dailyCap: 5, senderTitle: 'Lead' })).toEqual([200, { dailyCap: 5, senderTitle: 'Lead' }]);
      expect(await patch('ian', { teams: [] })).toEqual([200, { teams: [] }]);
      expect(await patch('ian', { paused: true })).toMatchObject([200, { paused: true, pausedByAdmin: true }]);
    });
    it('cannot hand out power or reach past their team', async () => {
      for (const fields of [{ role: 'ADMIN' }, { role: 'ORGANIZER' }, { leads: ['SPONSOR'] }, { leads: [] }, { disabled: true }, { disabled: false }, { timezone: 'UTC' }, { teams: ['SPONSOR', 'FACULTY'] }]) expect(await patch('ian', fields)).toEqual([403, undefined]);
      for (const id of ['mark', 'mara', 'admin', 'iris', 'boss', 'newbie', 'gone', 'nobody']) for (const fields of [{ dailyCap: 5 }, { teams: [] }, { teams: ['SPONSOR'] }, { paused: true }]) expect(await patch(id, fields)).toEqual([403, undefined]);
      expect(await patch('ian', { dailyCap: 5 }, ian)).toEqual([403, undefined]);
    });
    it('only takes someone on both teams off their own', async () => {
      expect(await patch('both', { teams: [] })).toEqual([200, { teams: ['FACULTY'] }]);
      expect(await patch('both', { dailyCap: 1 })).toEqual([403, undefined]);
    });
    it('lifts their own pause, not a super admin or safety one', async () => {
      const me = db.state.users.find((u) => u.id === 'ian')!;
      const was = { paused: me.paused, pausedReason: me.pausedReason };
      Object.assign(me, { paused: true, pausedReason: 'manual' });
      expect(await patch('ian', { paused: false })).toEqual([403, undefined]);
      expect(await patch('ian', { paused: true })).toEqual([200, undefined]);
      Object.assign(me, { pausedReason: 'a team lead paused you' });
      expect(await patch('ian', { paused: false })).toMatchObject([200, { paused: false }]);
      Object.assign(me, was);
    });
    it('invites organizers to their own team only', async () => {
      expect(await invite('new@acmutd.co', { teams: ['SPONSOR'] })).toMatchObject([201, 'create', { role: 'ORGANIZER', teams: ['SPONSOR'], leads: [] }]);
      for (const body of [{}, { teams: ['FACULTY'] }, { teams: ['FACULTY', 'SPONSOR'] }, { teams: ['SPONSOR'], leads: ['SPONSOR'] }, { role: 'ADMIN' }, { role: 'ADMIN', teams: ['SPONSOR'] }]) expect((await invite('new@acmutd.co', body))[1]).toBeUndefined();
      expect((await invite('new@acmutd.co', { teams: ['SPONSOR'] }, ian))[0]).toBe(403);
    });
    it('an invite never changes who someone already is', async () => {
      for (const u of db.state.users) u.email = `${u.id}@acmutd.co`;
      expect(await invite('mark@acmutd.co', { teams: ['SPONSOR'] })).toEqual([201, 'update', { teams: ['FACULTY', 'SPONSOR'] }]);
      for (const who of ['admin', 'mara', 'boss', 'gone']) expect(await invite(`${who}@acmutd.co`, { teams: ['SPONSOR'] })).toEqual([403, undefined, undefined]);
      for (const u of db.state.users) u.email = `${u.id}@example.org`;
    });
    it('sees settings only for people they manage', async () => {
      const list = (await call(iris, organizers.GET, '/organizers')).data as { id: string; say: string | null; dailyCap?: number }[];
      expect(list.map((p) => [p.id, p.say, p.dailyCap !== undefined])).toEqual([['admin', null, false], ['ian', 'manage', true], ['iris', null, false], ['both', 'remove', false], ['boss', null, false], ['gone', null, false]]);
    });
  });
});
