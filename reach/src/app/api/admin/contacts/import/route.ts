import { z } from 'zod';
import { kindSchema } from '@/lib/kind-schema';
import { requireUser } from '@/lib/auth';
import { assertAnyLead, assertLead, peopleOn } from '@/lib/roles';
import { importRows, parseCsv, type ImportedContact, type Mapping } from '@/lib/csv-import';
import type { Kind } from '@/lib/kind';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { checkDomains, domainOf } from '@/lib/mx';
import { GROUPS, vendorKey } from '@/lib/logistics';
import { industryHas } from '@/lib/overlap';
import { addToSheet } from '@/lib/sheets';
import type { Stage } from '@/lib/stage';
import type { ContactStatus } from '@prisma/client';

export const maxDuration = 60;

const column = z.string().max(200).optional();
const schema = z.object({
  kind: kindSchema.default('FACULTY'),
  /** What to call this sheet on Contacts. The same name again adds to that sheet. */
  sheet: z.string().trim().min(1, 'Give this sheet a name').max(60),
  /** Which group a sheet of vendors is. */
  category: z.enum(GROUPS).optional(),
  csv: z.string().min(1).max(4_000_000),
  mapping: z.object({
    /** Left out only for vendors. */
    email: column,
    name: column,
    title: column,
    department: column,
    uni: column,
    company: column,
    website: column,
    industry: column,
    location: column,
    phone: column,
    item: column,
    quote: column,
    verification: column,
    poc: column,
    stage: column,
    notes: column,
    lastFollowUp: column,
    nextFollowUp: column,
  }),
  /** Sheet owner name -> user id, as confirmed on screen. Null or missing leaves those contacts waiting for that person. */
  owners: z.record(z.string().max(200), z.string().nullable()).default({}),
  /** Refresh owner, stage and notes on contacts that are already in SPARK. */
  updateExisting: z.boolean().default(false),
});

const CHUNK = 1000;
type Vendor = { id: string; status: ContactStatus; stage: Stage };
/** Vendors on the list who have no address, by the name they are recognised by. */
const vendorsWithoutEmail = async () =>
  new Map((await prisma.contact.findMany({ where: { kind: 'LOGISTICS', email: null }, select: { id: true, company: true, name: true, status: true, stage: true } })).map((c): [string, Vendor] => [vendorKey(c), c]));

const toEnum = (v: ImportedContact['verification']) => v.toUpperCase() as 'VALID' | 'RISKY' | 'INVALID' | 'UNKNOWN';

/**
 * Bring contacts SPARK already has in line with the sheet. Only mapped columns with a value are written, so a blank
 * cell never wipes something typed in SPARK, and owner only changes before sending (replies are matched per sender).
 */
async function refreshExisting(known: ImportedContact[], kind: Kind, mapping: Mapping, ownerOf: (poc: string) => string | null, noEmail: ReadonlyMap<string, Vendor>): Promise<number> {
  const rows = await prisma.contact.findMany({
    where: { email: { in: known.flatMap((k) => k.email ?? []) }, kind },
    select: { id: true, email: true, status: true, stage: true },
  });
  const byEmail = new Map(rows.map((r) => [r.email, r]));
  const writes = known.flatMap((k) => {
    const cur = k.email ? byEmail.get(k.email) : noEmail.get(vendorKey(k));
    if (!cur) return [];
    const owner = ownerOf(k.poc);
    const data = {
      ...(k.poc ? { pocName: k.poc } : {}),
      ...(owner && cur.status === 'PENDING' ? { assignedToId: owner } : {}),
      // "Not contacted" or an older "Reached out" in the sheet must not undo what SPARK knows happened since.
      ...(mapping.stage && k.stage !== 'NEW' && !(k.stage === 'REACHED_OUT' && cur.stage !== 'NEW') ? { stage: k.stage } : {}),
      ...(k.notes ? { notes: k.notes } : {}),
      ...(k.lastFollowUp ? { lastFollowUp: k.lastFollowUp } : {}),
      ...(k.nextFollowUp ? { nextFollowUp: k.nextFollowUp } : {}),
      ...(k.phone ? { phone: k.phone } : {}),
      ...(k.item ? { item: k.item } : {}),
      ...(k.quote ? { quote: k.quote } : {}),
    };
    return Object.keys(data).length ? [prisma.contact.update({ where: { id: cur.id }, data })] : [];
  });
  for (let i = 0; i < writes.length; i += 200) await prisma.$transaction(writes.slice(i, i + 200));
  return writes.length;
}

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  assertAnyLead(user);
  if (Number(req.headers.get('content-length') ?? 0) > 5_000_000) throw new HttpError(413, 'CSV too large (max about 4 MB)');
  const { csv, sheet, mapping, kind, owners, updateExisting, category } = await parseBody(req, schema);
  assertLead(user, kind);
  const { headers, rows } = parseCsv(csv);
  const needed = kind === 'LOGISTICS' ? mapping.company : mapping.email;
  if (!needed || !headers.includes(needed)) throw new HttpError(400, needed ? `Column "${needed}" not found` : `Pick the ${kind === 'LOGISTICS' ? 'company' : 'email'} column`);
  if (kind === 'LOGISTICS' && !category) throw new HttpError(400, 'Pick what these vendors are for: food, swag or in-kind');

  const emails = (await prisma.contact.findMany({ where: { email: { not: null } }, select: { email: true } })).map((c) => c.email!);
  const existing = new Set([...emails, ...(kind === 'LOGISTICS' ? (await vendorsWithoutEmail()).keys() : [])]);
  const result = importRows(rows, mapping, existing, kind);

  // Domains that cannot receive mail at all are saved as INVALID, so they are never sent to (and never re-imported).
  const statuses = await checkDomains(result.contacts.flatMap((c) => (c.email ? domainOf(c.email) : [])));
  let undeliverable = 0;
  for (const c of result.contacts) {
    if (c.email && statuses.get(domainOf(c.email)) === 'dead') {
      c.verification = 'invalid';
      c.status = 'invalid';
      undeliverable++;
    }
  }

  // Only this team's people can be POC. Anyone else's contacts still come in, waiting under the name in the sheet.
  const active = new Set((await prisma.user.findMany({ where: peopleOn(kind), select: { id: true } })).map((u) => u.id));
  const ownerOf = (poc: string): string | null => {
    const id = Object.hasOwn(owners, poc) ? owners[poc] : null;
    return id && active.has(id) ? id : null;
  };
  const notOnTeam = Object.keys(owners).filter((poc) => owners[poc] && !ownerOf(poc));

  let created = 0;
  for (let i = 0; i < result.contacts.length; i += CHUNK) {
    const res = await prisma.contact.createMany({
      data: result.contacts.slice(i, i + CHUNK).map((c) => ({
        email: c.email,
        name: c.name,
        title: c.title,
        department: c.department,
        uni: c.uni,
        kind: c.kind,
        company: c.company,
        website: c.website,
        industry: c.industry,
        location: c.location,
        phone: c.phone,
        item: c.item,
        quote: c.quote,
        category: kind === 'LOGISTICS' ? category : '',
        verification: toEnum(c.verification),
        status: c.status === 'invalid' ? ('INVALID' as const) : ('PENDING' as const),
        assignedToId: ownerOf(c.poc),
        pocName: c.poc,
        stage: c.stage,
        notes: c.notes,
        lastFollowUp: c.lastFollowUp,
        nextFollowUp: c.nextFollowUp,
      })),
      skipDuplicates: true,
    });
    created += res.count;
  }
  const noEmail = kind === 'LOGISTICS' ? await vendorsWithoutEmail() : new Map<string, Vendor>();
  const updated = updateExisting ? await refreshExisting(result.known, kind, mapping, ownerOf, noEmail) : 0;
  const all = [...result.contacts, ...result.known];
  const sheetId = all.length ? await addToSheet(kind, sheet, all.flatMap((c) => c.email ?? []), all.flatMap((c) => (c.email ? [] : (noEmail.get(vendorKey(c))?.id ?? [])))) : null;
  const overlap = kind === 'LOGISTICS' ? [...(await industryHas(result.contacts.map((c) => c.company))).values()].map((o) => o.company).slice(0, 20) : [];
  return ok({ sheetId, overlap, summary: { ...result.summary, imported: created - undeliverable, undeliverable, updated, notOnTeam }, rejected: result.rejected.slice(0, 25) });
});
