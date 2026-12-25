export interface Taggable {
  id: string;
  name: string;
}
export interface Piece {
  text: string;
  /** Set when this piece is a tag. */
  person?: Taggable;
}

/** Cut a message into plain text and @tags. "@Sam Rivera" wins over "@Sam", and "@Samuel" is not "@Sam". */
export function splitTags(body: string, people: readonly Taggable[]): Piece[] {
  const byLength = [...people].filter((p) => p.name).sort((a, b) => b.name.length - a.name.length);
  const out: Piece[] = [];
  let plain = '';
  for (let i = 0; i < body.length; ) {
    // Not inside an address like kim@acme.com.
    const starts = body[i] === '@' && !/[\w.]/.test(body[i - 1] ?? ' ');
    const hit = starts ? byLength.find((p) => body.slice(i + 1, i + 1 + p.name.length).toLowerCase() === p.name.toLowerCase() && !/[\p{L}\p{N}_]/u.test(body[i + 1 + p.name.length] ?? ' ')) : undefined;
    if (!hit) {
      plain += body[i++];
      continue;
    }
    if (plain) out.push({ text: plain });
    plain = '';
    const end = i + 1 + hit.name.length;
    out.push({ text: body.slice(i, end), person: hit });
    i = end;
  }
  if (plain) out.push({ text: plain });
  return out;
}

/** Everyone tagged in a message. Two people with the same name are both told, since nobody can tell which was meant. */
export function taggedIds(body: string, people: readonly Taggable[]): string[] {
  const names = new Set(splitTags(body, people).flatMap((p) => (p.person ? [p.person.name.toLowerCase()] : [])));
  return people.filter((p) => names.has(p.name.toLowerCase())).map((p) => p.id);
}

/** Who hears about a new message: those tagged, the POC, and anyone already talking, but never its author. */
export function whoToTell(o: { authorId: string; tagged: readonly string[]; pocId: string | null; talking: readonly string[] }): { userId: string; tagged: boolean }[] {
  const ids = new Set([...o.tagged, ...(o.pocId ? [o.pocId] : []), ...o.talking]);
  ids.delete(o.authorId);
  return [...ids].map((userId) => ({ userId, tagged: o.tagged.includes(userId) }));
}

/** The unfinished "@sa" just before the cursor, or null when nobody is being tagged. */
export function tagBeingTyped(text: string, cursor: number): { from: number; query: string } | null {
  const m = /(?:^|[\s(])@([^\n@]{0,40})$/.exec(text.slice(0, cursor));
  return m ? { from: cursor - m[1].length - 1, query: m[1] } : null;
}
