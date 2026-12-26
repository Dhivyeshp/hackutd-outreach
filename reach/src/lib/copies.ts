import { z } from 'zod';

/** Who else gets a reply. */
export interface Copies {
  cc: string[];
  bcc: string[];
}
export const NO_COPIES: Copies = { cc: [], bcc: [] };

const address = z.string().trim().toLowerCase().max(254).pipe(z.email());
const list = z.array(address).max(25, 'Up to 25 people').default([]);
export const copiesSchema = { cc: list, bcc: list };

/** Addresses out of typed or pasted text, like "Lee <lee@acme.com>, bo@acme.com". `left` is what isn't one. */
export function readAddresses(text: string): { found: string[]; left: string } {
  const found: string[] = [];
  const left: string[] = [];
  for (const piece of (text.match(/("[^"]*"|[^,;\n])+/g) ?? []).map((p) => p.trim()).filter(Boolean)) {
    const inside = /<([^<>]+)>\s*$/.exec(piece)?.[1];
    const all = (inside ? [inside] : piece.split(/\s+/)).map((a) => address.safeParse(a));
    if (all.every((a) => a.success)) found.push(...all.map((a) => a.data!));
    else left.push(piece);
  }
  return { found: [...new Set(found)], left: left.join(', ') };
}

/** Nobody twice, and not whoever it is to or from. Someone in both lists is in Cc, where the others can see them. */
export function tidyCopies(c: Copies, not: readonly string[]): Copies {
  const seen = new Set(not.map((a) => a.toLowerCase()));
  const fresh = (all: readonly string[]) => all.filter((a) => !seen.has(a.toLowerCase()) && !!seen.add(a.toLowerCase()));
  return { cc: fresh(c.cc), bcc: fresh(c.bcc) };
}
export const andOthers = (to: string, c: Copies) => {
  const n = c.cc.length + c.bcc.length;
  return n ? `${to} and ${n} other${n > 1 ? 's' : ''}` : to;
};
