import Papa from 'papaparse';
import type { Kind } from './kind';
import { splitContactCell } from './contact-cell';
import { otherWays, vendorKey } from './logistics';
import { normalizeStage, type Stage } from './stage';

export type Verification = 'valid' | 'risky' | 'invalid' | 'unknown';
export type ContactField =
  | 'email'
  | 'name'
  | 'title'
  | 'department'
  | 'uni'
  | 'company'
  | 'website'
  | 'industry'
  | 'location'
  | 'phone'
  | 'item'
  | 'quote'
  | 'verification'
  | 'poc'
  | 'stage'
  | 'notes'
  | 'lastFollowUp'
  | 'nextFollowUp';
export type Mapping = Partial<Record<ContactField, string | undefined>>;

export interface ImportedContact {
  /** Null only for a vendor who has to be called or reached through a form. */
  email: string | null;
  kind: Kind;
  name: string;
  title: string;
  department: string;
  uni: string;
  company: string;
  website: string;
  industry: string;
  location: string;
  phone: string;
  item: string;
  quote: string;
  verification: Verification;
  status: 'pending' | 'invalid';
  poc: string;
  stage: Stage;
  notes: string;
  lastFollowUp: string;
  nextFollowUp: string;
}

export interface ImportResult {
  contacts: ImportedContact[];
  /** Rows whose email is already in SPARK, so the caller can refresh owner, stage and notes. */
  known: ImportedContact[];
  rejected: { row: number; reason: string; value: string }[];
  summary: { total: number; imported: number; duplicates: number; invalidSyntax: number; invalidVerified: number };
}

// "Status" is left out: in a tracking sheet it means Confirmed / Ghosted / Reached out, not a verification result.
const VERIFICATION_ALIASES = ['verification', 'result', 'verify', 'zb status', 'neverbounce result'];

const TRACKING_FIELDS = {
  poc: ['assigned to', 'assigned', 'poc', 'owner', 'organizer', 'point of contact'],
  stage: ['stage', 'status'],
  notes: ['notes', 'note', 'comments'],
  lastFollowUp: ['last follow-up', 'last follow up', 'last followup', 'last contacted'],
  nextFollowUp: ['next follow up', 'next follow-up', 'next followup'],
};

/** Which fields each kind of list uses, with the CSV header names we auto-match. */
export const FIELDS_BY_KIND: Record<Kind, Partial<Record<ContactField, string[]>>> = {
  FACULTY: {
    email: ['email', 'e-mail', 'email address', 'mail'],
    name: ['name', 'full name', 'professor', 'faculty'],
    title: ['title', 'position', 'role'],
    department: ['department', 'dept', 'dept_hint', 'division'],
    uni: ['uni', 'university', 'school', 'institution'],
    // Professor lists come from scrapers, where "Status" is the verification result.
    verification: [...VERIFICATION_ALIASES, 'status'],
    ...TRACKING_FIELDS,
    stage: ['stage'],
  },
  SPONSOR: {
    email: ['best_email', 'email', 'e-mail', 'email address', 'contact email', 'email/contact', 'mail'],
    company: ['name', 'company', 'company name', 'organization', 'organisation'],
    name: ['contact_name', 'contact name', 'contact', 'person', 'full name'],
    title: ['title', 'position', 'role'],
    website: ['website', 'url', 'site'],
    industry: ['industry', 'sector'],
    location: ['location', 'city', 'hq'],
    verification: VERIFICATION_ALIASES,
    ...TRACKING_FIELDS,
  },
  // Best match first: these sheets have both "Name" and "Restaurant Name", or both "Contact" and "Contact Information".
  LOGISTICS: {
    email: ['email', 'e-mail', 'email address', 'contact email', 'contact information', 'contact info', 'contact'],
    company: ['company name', 'restaurant name', 'company', 'vendor', 'vendor name', 'restaurant', 'potential vendor(s)', 'potential vendor', 'brand', 'name'],
    poc: ['hackutd poc', 'assigned to', 'assigned', 'poc', 'owner', 'organizer'],
    name: ['contact name', 'point of contact', 'contact person', 'contact', 'name'],
    item: ['swag item', 'item', 'product', 'non veg meal', 'meal', 'meals'],
    quote: ['price per meal/quote', 'price per meal', 'quote', 'price', 'cost', 'estimate'],
    phone: ['phone', 'phone number', 'contact number'],
    website: ['website', 'url', 'site', 'link'],
    location: ['location', 'city', 'address'],
    stage: ['stage', 'status'],
    notes: ['notes', 'other notes', 'additional information', 'notes / swag item', 'comments', 'note'],
    lastFollowUp: TRACKING_FIELDS.lastFollowUp,
    nextFollowUp: TRACKING_FIELDS.nextFollowUp,
  },
};

export { isValidEmailSyntax } from './contact-cell';

export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const res = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  // Pasted sheets often have unnamed columns off to the side. They cannot be mapped, so leave them out.
  return { headers: (res.meta.fields ?? []).filter((h) => h && !/^_\d+$/.test(h)), rows: res.data };
}

export function guessMapping(headers: string[], kind: Kind = 'FACULTY'): Mapping {
  const mapping: Mapping = {};
  if (kind === 'LOGISTICS') {
    const free = new Set(headers);
    for (const [field, aliases] of Object.entries(FIELDS_BY_KIND[kind]) as [ContactField, string[]][]) {
      const found = aliases.flatMap((a) => [...free].find((h) => h.trim().toLowerCase() === a) ?? [])[0];
      if (found) free.delete(found);
      mapping[field] = found;
    }
    return mapping;
  }
  for (const [field, aliases] of Object.entries(FIELDS_BY_KIND[kind]) as [ContactField, string[]][]) {
    mapping[field] = headers.find((h) => aliases.includes(h.trim().toLowerCase()));
  }
  return mapping;
}

export function normalizeVerification(raw: string | undefined): Verification {
  const v = (raw ?? '').trim().toLowerCase();
  if (['valid', 'deliverable', 'ok', 'good', 'safe', 'pass'].includes(v)) return 'valid';
  if (['risky', 'catch-all', 'catchall', 'catch_all', 'accept_all', 'accept-all', 'role', 'disposable'].includes(v)) return 'risky';
  if (['invalid', 'undeliverable', 'bad', 'bounce', 'do_not_mail', 'spamtrap', 'abuse'].includes(v)) return 'invalid';
  return 'unknown';
}

/**
 * Sponsor lists are hand-curated, so without a verification column they are treated as valid.
 * Faculty lists are scraped, so without one they stay "unknown".
 * A vendor without an address still comes in, because some can only be called. `existing` holds those by vendorKey.
 */
export function importRows(
  rows: Record<string, string>[],
  mapping: Mapping,
  existing: ReadonlySet<string>,
  kind: Kind = 'FACULTY',
): ImportResult {
  const vendors = kind === 'LOGISTICS';
  if (vendors && !mapping.company) throw new Error('A company column mapping is required');
  if (!vendors && !mapping.email) throw new Error('An email column mapping is required');
  const get = (row: Record<string, string>, f: ContactField) => {
    const col = mapping[f];
    const v = col && Object.hasOwn(row, col) ? row[col] : '';
    return typeof v === 'string' ? v.trim() : '';
  };
  const defaultVerification: Verification = kind === 'FACULTY' ? 'unknown' : 'valid';
  // A sheet can have two "Notes" columns; keep the text from both.
  const notesOf = (row: Record<string, string>) => {
    const col = mapping.notes;
    if (!col) return '';
    const cols = Object.keys(row).filter((h) => h === col || (h.startsWith(`${col}_`) && /^\d+$/.test(h.slice(col.length + 1))));
    return cols.map((h) => (typeof row[h] === 'string' ? row[h].trim() : '')).filter(Boolean).join(' · ').slice(0, 2000);
  };
  const seen = new Set(existing);
  const taken = new Set<string>();
  const result: ImportResult = {
    contacts: [],
    known: [],
    rejected: [],
    summary: { total: 0, imported: 0, duplicates: 0, invalidSyntax: 0, invalidVerified: 0 },
  };

  rows.forEach((row, i) => {
    const cell = get(row, 'email');
    const company = get(row, 'company');
    // Section headings ("New contacts") and spacer rows: no mapped column has anything besides the first.
    const filled = (Object.keys(mapping) as ContactField[]).filter((f) => get(row, f));
    if (kind === 'SPONSOR' && filled.every((f) => f === 'company')) return;
    result.summary.total++;
    const found = splitContactCell(cell);
    // A vendor's name with nothing beside it could just as well be a heading, so it is reported and not added.
    const callable = vendors && !!company && filled.some((f) => f !== 'company');
    const people: { email: string | null; name: string }[] = found.length ? found : callable ? [{ email: null, name: '' }] : [];
    const other = found.length ? { phone: '', link: '', rest: '' } : otherWays(cell);
    if (!people.length) {
      result.summary.invalidSyntax++;
      result.rejected.push({ row: i + 2, reason: vendors ? 'only a name' : cell ? 'no email address in this cell' : 'no email', value: cell ? `${company} ${cell}`.trim() : company });
      return;
    }
    const verification = mapping.verification ? normalizeVerification(get(row, 'verification')) : defaultVerification;
    for (const person of people) {
      const name = get(row, 'name') || person.name;
      const key = person.email ?? vendorKey({ company, name });
      if (taken.has(key)) {
        result.summary.duplicates++;
        continue;
      }
      taken.add(key);
      const contact: ImportedContact = {
        email: person.email,
        kind,
        name,
        title: get(row, 'title'),
        department: get(row, 'department'),
        uni: get(row, 'uni'),
        company,
        website: get(row, 'website') || other.link,
        industry: get(row, 'industry'),
        location: get(row, 'location'),
        phone: (get(row, 'phone') || other.phone).slice(0, 60),
        item: get(row, 'item').slice(0, 200),
        quote: get(row, 'quote').slice(0, 200),
        verification,
        status: verification === 'invalid' ? 'invalid' : 'pending',
        poc: get(row, 'poc'),
        stage: normalizeStage(get(row, 'stage')),
        notes: [vendors && other.rest, notesOf(row)].filter(Boolean).join(' · ').slice(0, 2000),
        lastFollowUp: get(row, 'lastFollowUp').slice(0, 200),
        nextFollowUp: get(row, 'nextFollowUp').slice(0, 200),
      };
      if (seen.has(key)) {
        result.summary.duplicates++;
        result.known.push(contact);
        continue;
      }
      if (verification === 'invalid') result.summary.invalidVerified++;
      result.contacts.push(contact);
      result.summary.imported++;
    }
  });
  return result;
}
