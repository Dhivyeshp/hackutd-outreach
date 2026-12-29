import Papa from 'papaparse';
import { z } from 'zod';
import type { ContactField, Mapping } from './csv-import';
import { splitContactCell } from './contact-cell';
import type { Kind } from './kind';
import { normalizeStage, STAGES, STAGE_LABEL, type Stage } from './stage';

/**
 * Reading sheets that are not a plain table: sideways trackers, title lines, several lists stacked in one tab.
 * The AI only describes where things are. The code here copies the cells, so an address can never be made up.
 */

export const LAYOUT_FIELDS = ['email', 'company', 'name', 'title', 'department', 'uni', 'website', 'industry', 'location', 'phone', 'item', 'quote', 'poc', 'stage', 'notes', 'lastFollowUp', 'nextFollowUp'] as const satisfies readonly ContactField[];
type LayoutField = (typeof LAYOUT_FIELDS)[number];

/** All positions are 1-based. In a `down` list a contact is a row and positions are columns; in an `across` list it is the reverse. */
export const layoutSchema = z.object({
  lists: z.array(
    z.object({
      title: z.string(),
      kind: z.enum(['SPONSOR', 'FACULTY', 'LOGISTICS', 'OTHER']),
      direction: z.enum(['down', 'across']),
      headerAt: z.number().int().nullable(),
      first: z.number().int(),
      last: z.number().int().nullable(),
      fields: z.array(z.object({ field: z.enum(LAYOUT_FIELDS), at: z.array(z.number().int()) })),
      companyRepeats: z.boolean(),
    }),
  ),
  statuses: z.array(z.object({ text: z.string(), stage: z.enum(STAGES) })),
});
export type SheetLayout = z.infer<typeof layoutSchema>;
export type SheetList = SheetLayout['lists'][number];
export type StatusMap = SheetLayout['statuses'];

export type Grid = string[][];

/** Every line is kept, blank ones too, so positions mean the same thing to the AI, the server and the browser. */
export const toGrid = (text: string): Grid => Papa.parse<string[]>(text, { skipEmptyLines: false }).data.map((r) => r.map((c) => c.trim()));

export const gridWidth = (grid: Grid) => grid.reduce((n, r) => Math.max(n, r.length), 0);

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const PHONE = /(?:\+?\d{1,2}[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const MAX_CELL = 70;
export const MAX_LINES = 1500;

/** Nothing sent to an AI needs a real address or phone number. */
export const hideContactDetails = (s: string) => s.replace(EMAIL, '[email]').replace(PHONE, '[phone]');

/** The sheet as the AI sees it: numbered filled cells, long text cut, and addresses and phone numbers hidden. */
export function describeGrid(grid: Grid): string {
  const cell = (c: string) => {
    const s = hideContactDetails(c).replace(/\s+/g, ' ');
    return s.length > MAX_CELL ? `${s.slice(0, MAX_CELL)}…` : s;
  };
  const lines = grid.slice(0, MAX_LINES).flatMap((row, r) => {
    const cells = row.flatMap((c, i) => (c ? [`${i + 1}=${cell(c)}`] : []));
    return cells.length ? [`R${r + 1}: ${cells.join(' | ')}`] : [];
  });
  const more = grid.length > MAX_LINES ? `\n(Rows ${MAX_LINES + 1} to ${grid.length} are not shown. They continue the last list.)` : '';
  return `${grid.length} rows, ${gridWidth(grid)} columns\n${lines.join('\n')}${more}`;
}

const size = (grid: Grid, l: SheetList) => (l.direction === 'down' ? { lines: grid.length, slots: gridWidth(grid) } : { lines: gridWidth(grid), slots: grid.length });

/** Drop anything that points outside the sheet, and lists with no email column, since those can't be contacted. Vendors can be called, so for them a company column is enough. */
export function cleanLayout(layout: SheetLayout, grid: Grid, kind: Kind = 'FACULTY'): SheetLayout {
  const lists = layout.lists.flatMap((l) => {
    const { lines, slots } = size(grid, l);
    const first = Math.max(1, l.first);
    const last = Math.min(lines, l.last ?? lines);
    const fields = l.fields.map((f) => ({ ...f, at: [...new Set(f.at)].filter((n) => n >= 1 && n <= slots) })).filter((f) => f.at.length);
    return first <= last && fields.some((f) => f.field === (kind === 'LOGISTICS' ? 'company' : 'email')) ? [{ ...l, first, last, fields }] : [];
  });
  return { ...layout, lists };
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function stageOf(raw: string, statuses: StatusMap): Stage {
  return statuses.find((s) => key(s.text) === key(raw))?.stage ?? normalizeStage(raw);
}

type Row = Partial<Record<LayoutField, string>>;

function rowsOf(grid: Grid, list: SheetList, statuses: StatusMap): Row[] {
  const at = (line: number, slot: number) => (list.direction === 'down' ? grid[line - 1]?.[slot - 1] : grid[slot - 1]?.[line - 1]) ?? '';
  const { lines } = size(grid, list);
  const out: Row[] = [];
  let company = '';
  for (let line = list.first; line <= (list.last ?? lines); line++) {
    if (line === list.headerAt) continue;
    const row: Row = {};
    const extra: string[] = [];
    for (const { field, at: slots } of list.fields) {
      const found = slots.map((slot) => [slot, at(line, slot)] as const).filter(([, v]) => v);
      if (!found.length) continue;
      if (field === 'email') row.email = found.map(([, v]) => v).join(', ');
      else if (field === 'stage') {
        const raw = found[0][1];
        row.stage = STAGE_LABEL[stageOf(raw, statuses)];
        // "met with them, waiting on budget" says more than a status can, so keep the words.
        if (raw.split(/\s+/).length > 3) extra.push(raw);
      } else if (field === 'notes') {
        for (const [slot, v] of found) {
          const label = found.length > 1 && list.headerAt ? at(list.headerAt, slot) : '';
          extra.push(label && !/^notes?:?$/i.test(label) ? `${label.replace(/:$/, '')}: ${v}` : v);
        }
      } else row[field] = found.map(([, v]) => v).join(' ');
    }
    if (extra.length) row.notes = extra.join(' · ');
    const filled = Object.keys(row).length;
    if (!filled) continue;
    if (row.company) {
      // A company with nothing beside it may be a heading. Carrying it down could put the wrong name in an email.
      company = filled > 1 ? row.company : '';
    } else if (list.companyRepeats && company && row.email) row.company = company;
    // An address sitting in a notes column is the contact, not a note about them.
    if (row.notes && row.email && key(row.notes) === key(row.email)) delete row.notes;
    out.push(row);
  }
  return out;
}

const HEADER: Record<LayoutField, string> = {
  email: 'Email', company: 'Company', name: 'Contact name', title: 'Title', department: 'Department', uni: 'University', website: 'Website',
  industry: 'Industry', location: 'Location', phone: 'Phone', item: 'Item', quote: 'Quote', poc: 'Assigned to', stage: 'Status', notes: 'Notes', lastFollowUp: 'Last follow-up', nextFollowUp: 'Next follow up',
};

/** Rewrite the chosen lists as one plain table with headers the importer already knows. */
export function tidySheet(grid: Grid, lists: readonly SheetList[], statuses: StatusMap): { csv: string; mapping: Mapping } {
  const rows = lists.flatMap((l) => rowsOf(grid, l, statuses));
  const used = LAYOUT_FIELDS.filter((f) => rows.some((r) => r[f]));
  return {
    csv: rows.length ? Papa.unparse({ fields: used.map((f) => HEADER[f]), data: rows.map((r) => used.map((f) => r[f] ?? '')) }) : '',
    mapping: Object.fromEntries(used.map((f) => [f, HEADER[f]])),
  };
}

export const countEmails = (grid: Grid, list: SheetList) => new Set(rowsOf(grid, list, []).flatMap((r) => splitContactCell(r.email ?? '').map((p) => p.email))).size;
