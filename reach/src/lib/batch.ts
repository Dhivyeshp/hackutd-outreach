import type { Variant } from './ab';
import { NEVER_SEND_STAGES, REPEAT_STAGES, type Stage } from './stage';

export interface Candidate {
  id: string;
  email: string | null;
  status: string;
  stage: Stage;
  verification: string;
  assignedToId: string | null;
}
export type SkipReason = 'in_review' | 'already_sent' | 'already_contacted' | 'in_conversation' | 'no_owner' | 'sender_blocked' | 'not_verified' | 'no_email';

/** Decide who in a selection gets the email, and say why everyone else does not. */
export function planBatch(
  contacts: readonly Candidate[],
  opts: { includeContacted: boolean; allowNonValid: boolean; blockedSenders: ReadonlySet<string> },
): { send: string[]; skipped: Partial<Record<SkipReason, number>> } {
  const send: string[] = [];
  const skipped: Partial<Record<SkipReason, number>> = {};
  for (const c of contacts) {
    const why = skipReason(c, opts);
    if (why) skipped[why] = (skipped[why] ?? 0) + 1;
    else send.push(c.id);
  }
  return { send, skipped };
}

function skipReason(c: Candidate, o: Parameters<typeof planBatch>[1]): SkipReason | null {
  if (c.status === 'IN_REVIEW') return 'in_review';
  if (c.status !== 'PENDING') return 'already_sent';
  if (NEVER_SEND_STAGES.includes(c.stage)) return 'in_conversation';
  if (REPEAT_STAGES.includes(c.stage) && !o.includeContacted) return 'already_contacted';
  if (!c.email) return 'no_email';
  if (c.verification === 'INVALID' || (c.verification !== 'VALID' && !o.allowNonValid)) return 'not_verified';
  if (!c.assignedToId) return 'no_owner';
  if (o.blockedSenders.has(c.assignedToId)) return 'sender_blocked';
  return null;
}

/**
 * Give out versions in an exact split. A coin flip per contact can land 32/18 on 50 people; going down a list
 * grouped by sender keeps both the total and every sender balanced, so one great sender cannot fake a winner.
 */
export function splitVariants(
  contacts: readonly { id: string; assignedToId: string | null }[],
  percentB: number,
  rand: () => number = Math.random,
): Map<string, Variant> {
  const shuffled = contacts.map((c) => ({ c, r: rand() })).sort((x, y) => (x.c.assignedToId ?? '').localeCompare(y.c.assignedToId ?? '') || x.r - y.r);
  const offset = rand() * 100;
  return new Map(
    shuffled.map(({ c }, i) => [c.id, Math.floor((offset + (i + 1) * percentB) / 100) > Math.floor((offset + i * percentB) / 100) ? 'B' : 'A']),
  );
}

/** Take N contacts, one from each owner in turn, so a small send is shared across POCs. */
export function pickEvenly<T extends { assignedToId: string | null }>(contacts: readonly T[], n: number): T[] {
  const lanes = new Map<string, T[]>();
  for (const c of contacts) {
    const key = c.assignedToId ?? '';
    const lane = lanes.get(key);
    if (lane) lane.push(c);
    else lanes.set(key, [c]);
  }
  const out: T[] = [];
  for (let i = 0; out.length < n; i++) {
    let took = false;
    for (const lane of lanes.values()) {
      if (i >= lane.length) continue;
      out.push(lane[i]);
      took = true;
      if (out.length === n) break;
    }
    if (!took) break;
  }
  return out;
}
