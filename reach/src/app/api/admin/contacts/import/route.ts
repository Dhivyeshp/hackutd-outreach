import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { assertAnyLead, assertLead, peopleOn } from '@/lib/roles';
import { importRows, parseCsv, type ImportedContact, type Mapping } from '@/lib/csv-import';
import type { Kind } from '@/lib/kind';
import { prisma } from '@/lib/db';
import { HttpError, handle, ok, parseBody } from '@/lib/http';
import { checkDomains, domainOf } from '@/lib/mx';
import { addToSheet } from '@/lib/sheets';

export const maxDuration = 60;

const column = z.string().max(200).optional();
const schema = z.object({
  kind: z.enum(['FACULTY', 'SPONSOR']).default('FACULTY'),
  /** What to call this sheet on Contacts. The same name again adds to that sheet. */
  sheet: z.string().trim().min(1, 'Give this sheet a name').max(60),
  csv: z.string().min(1).max(4_000_000),
  mapping: z.object({
    email: z.string().min(1).max(200),
    name: column,
    title: column,
    department: column,
    uni: column,
    company: column,
    website: column,
    industry: column,
    location: column,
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
const toEnum = (v: ImportedContact['verification']) => v.toUpperCase() as 'VALID' | 'RISKY' | 'INVALID' | 'UNKNOWN';

/**
 * Bring contacts SPARK already has in line with the sheet. Only mapped columns with a value are written, so a blank
 * cell never wipes something typed in SPARK, and owner only changes before sending (replies are matched per sender).
 */
async function refreshExisting(known: ImportedContact[], kind: Kind, mapping: Mapping, ownerOf: (poc: string) => string | null): Promise<number> {
  const rows = await prisma.contact.findMany({
    where: { email: { in: known.map((k) => k.email) }, kind },
    select: { id: true, email: true, status: true, stage: true },
  });
  const byEmail = new Map(rows.map((r) => [r.email, r]));
  const writes = known.flatMap((k) => {
    const cur = byEmail.get(k.email);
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
  const { csv, sheet, mapping, kind, owners, updateExisting } = await parseBody(req, schema);
  assertLead(user, kind);
  const { headers, rows } = parseCsv(csv);
  if (!headers.includes(mapping.email)) throw new HttpError(400, `Column "${mapping.email}" not found`);

  const existing = new Set((await prisma.contact.findMany({ select: { email: true } })).map((c) => c.email));
  const result = importRows(rows, mapping, existing, kind);

  // Domains that cannot receive mail at all are saved as INVALID, so they are never sent to (and never re-imported).
  const statuses = await checkDomains(result.contacts.map((c) => domainOf(c.email)));
  let undeliverable = 0;
  for (const c of result.contacts) {
    if (statuses.get(domainOf(c.email)) === 'dead') {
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
  const updated = updateExisting ? await refreshExisting(result.known, kind, mapping, ownerOf) : 0;
  const inIt = [...result.contacts, ...result.known].map((c) => c.email);
  const sheetId = inIt.length ? await addToSheet(kind, sheet, inIt) : null;
  return ok({ sheetId, summary: { ...result.summary, imported: created - undeliverable, undeliverable, updated, notOnTeam }, rejected: result.rejected.slice(0, 25) });
});
