import type { Prisma } from '@prisma/client';
import { prisma } from './db';
import type { Kind } from './kind';

const CHUNK = 1000;

export interface SheetTab {
  id: string;
  name: string;
  count: number;
}

/** Contacts imported before sheets had names are in no sheet, and are shown together under this id. */
export const NO_SHEET = 'none';

export const inSheet = (sheet: string | undefined): Prisma.ContactWhereInput =>
  !sheet ? {} : { sheets: sheet === NO_SHEET ? { none: {} } : { some: { sheetId: sheet } } };

/** Put these addresses in the team's sheet of this name, making it if it's new. Importing under the same name adds to it. `ids` are vendors without an address. */
export async function addToSheet(kind: Kind, name: string, emails: string[], ids: string[] = []): Promise<string> {
  const same = await prisma.sheet.findFirst({ where: { kind, name: { equals: name, mode: 'insensitive' } }, select: { id: true } });
  const { id } = same ?? (await prisma.sheet.upsert({ where: { kind_name: { kind, name } }, create: { kind, name }, update: {}, select: { id: true } }));
  for (let i = 0; i < emails.length; i += CHUNK) {
    // An address another team already has stays theirs, so it doesn't join this sheet.
    const found = await prisma.contact.findMany({ where: { kind, email: { in: emails.slice(i, i + CHUNK) } }, select: { id: true } });
    await prisma.sheetContact.createMany({ data: found.map((c) => ({ sheetId: id, contactId: c.id })), skipDuplicates: true });
  }
  if (ids.length) await prisma.sheetContact.createMany({ data: ids.map((contactId) => ({ sheetId: id, contactId })), skipDuplicates: true });
  return id;
}

/** The sheets that hold someone this person can see, oldest first, with how many. */
export async function sheetTabs(kind: Kind, seen: Prisma.ContactWhereInput): Promise<SheetTab[]> {
  const [sheets, loose] = await Promise.all([
    prisma.sheet.findMany({
      where: { kind, contacts: { some: { contact: seen } } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, name: true, _count: { select: { contacts: { where: { contact: seen } } } } },
    }),
    prisma.contact.count({ where: { AND: [seen, inSheet(NO_SHEET)] } }),
  ]);
  const tabs = sheets.map((s) => ({ id: s.id, name: s.name, count: s._count.contacts }));
  return loose && tabs.length ? [{ id: NO_SHEET, name: 'Earlier imports', count: loose }, ...tabs] : tabs;
}
