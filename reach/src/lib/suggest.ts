export interface Person {
  name: string;
  email: string;
  org?: string;
  /** One of your contacts that nobody has emailed yet. */
  first?: boolean;
}
const ROBOT = /(^|[.+_-])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounces?)([.+_@-]|$)/i;

/** One entry per address with the best name seen, most often first. Leaves out yourself and addresses nobody reads. */
export function settle(all: readonly Person[], me: string): Person[] {
  const by = new Map<string, Person & { times: number }>();
  for (const p of all) {
    const email = p.email.toLowerCase();
    if (!/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(email) || email === me.toLowerCase() || ROBOT.test(email)) continue;
    const had = by.get(email);
    const name = p.name && p.name.toLowerCase() !== email ? p.name : '';
    if (had) {
      had.times++;
      had.name ||= name;
    } else by.set(email, { name, email, times: 1 });
  }
  return [...by.values()].sort((a, b) => b.times - a.times).map(({ name, email }) => ({ name, email }));
}

/** Who someone may mean by what they typed: the start of any word in a name, or of an address. */
export function matching(known: readonly Person[], contacts: readonly Person[], typed: string, not: readonly string[], most = 6): Person[] {
  const q = typed.trim().toLowerCase();
  if (!q) return [];
  const starts = (p: Person) => p.email.startsWith(q) || p.email.split('@')[1].startsWith(q) || ` ${p.name.toLowerCase()}`.includes(` ${q}`);
  const taken = new Set(not.map((a) => a.toLowerCase()));
  const listed = new Map(contacts.map((c) => [c.email.toLowerCase(), c]));
  const out: Person[] = [];
  for (const p of [...known.filter(starts), ...contacts]) {
    const email = p.email.toLowerCase();
    if (taken.has(email)) continue;
    taken.add(email);
    out.push(listed.get(email) ?? p);
  }
  return out.slice(0, most);
}
