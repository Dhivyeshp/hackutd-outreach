import { prisma } from './db';
import { companyKey } from './logistics';

/** Companies Industry already has, by key, with who is on it. Nothing else about them is anyone else's business. */
export async function industryHas(companies: readonly string[]): Promise<Map<string, { company: string; poc: string }>> {
  const want = new Set(companies.map(companyKey).filter(Boolean));
  if (!want.size) return new Map();
  // One company is looked up by its longest word, many against the whole list.
  const word = companies.length === 1 ? companies[0].split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] : '';
  const rows = await prisma.contact.findMany({
    where: { kind: 'SPONSOR', status: { not: 'DUPLICATE' }, company: word ? { contains: word, mode: 'insensitive' } : { not: '' } },
    select: { company: true, pocName: true, assignedTo: { select: { name: true, email: true } } },
  });
  const found = new Map<string, { company: string; poc: string }>();
  for (const r of rows) {
    const key = companyKey(r.company);
    if (!want.has(key) || found.get(key)?.poc) continue;
    found.set(key, { company: r.company, poc: r.assignedTo?.name || r.assignedTo?.email || r.pocName });
  }
  return found;
}
