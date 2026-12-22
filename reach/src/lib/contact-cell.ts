const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const FIND_EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

export function isValidEmailSyntax(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

/** Shared inboxes: "campus.recruiting@" is not a person called Campus. */
const NOT_A_NAME = /campus|recruit|sponsor|market|partner|event|contact|info|hello|team|career|talent|universit|student|leader|support|sales|admin|office|press|media|community/i;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** "tarah.stewart@pnc.com" -> "Tarah Stewart". Only for a clear first.last shape; anything else returns ''. */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0];
  if (NOT_A_NAME.test(local)) return '';
  const m = /^([a-z]{3,})[._-](?:[a-z][._-])?([a-z]{2,}(?:-[a-z]{2,})?)\d*$/i.exec(local);
  return m ? `${cap(m[1])} ${m[2].split('-').map(cap).join('-')}` : '';
}

/** What is left of a cell once emails, links and punctuation are gone, if it reads like a person's name. */
function leftoverName(cell: string): string {
  const rest = cell
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(FIND_EMAIL, ' ')
    .replace(/[<>"“”(),;:|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /^[\p{L}][\p{L}'’.-]*( [\p{L}][\p{L}'’.-]*){0,3}$/u.test(rest) ? rest : '';
}

/**
 * Pull every person out of one spreadsheet cell. Handles "a@x.com, b@x.com", "Jane Doe <jane@x.com>",
 * "a@x.com || b@x.com", line breaks, and a stray LinkedIn link next to the address.
 */
export function splitContactCell(cell: string): { email: string; name: string }[] {
  const emails = [...new Set((cell.match(FIND_EMAIL) ?? []).map((e) => e.replace(/^['.]+/, '').toLowerCase()))].filter(isValidEmailSyntax);
  // A written name can only be matched to a person when there is exactly one address.
  const written = emails.length === 1 ? leftoverName(cell) : '';
  return emails.map((email) => ({ email, name: written || nameFromEmail(email) }));
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Match a sheet's "Assigned to" name to an account: full name, else a first name only one person has. */
export function matchPoc<T extends { name: string; email: string }>(poc: string, people: readonly T[]): T | null {
  const want = norm(poc);
  if (!want) return null;
  if (poc.includes('@')) return people.find((p) => p.email.toLowerCase() === poc.trim().toLowerCase()) ?? null;
  const exact = people.filter((p) => norm(p.name) === want);
  if (exact.length === 1) return exact[0];
  // Invited people have no name until they sign in, so also try first.last@ and firstlast@.
  const joined = want.replace(/ /g, '');
  const oneWord = !want.includes(' ');
  const byEmail = oneWord ? [] : people.filter((p) => p.email.split('@')[0].toLowerCase().replace(/[^a-z]/g, '') === joined);
  if (byEmail.length === 1) return byEmail[0];
  if (!oneWord) return null;
  const first = people.filter((p) => norm(p.name).split(' ')[0] === want);
  return first.length === 1 ? first[0] : null;
}
