import { POSITIVE_STAGES, type Stage } from './stage';
import type { Variant } from './ab';

const DAY = 86_400_000;
const Z = 1.96;
/** Below this many delivered emails per version the numbers are shown but no winner is named. */
export const MIN_PER_VERSION = 20;
/** Emails younger than this may still get a reply. */
const SETTLE_DAYS = 3;

export interface TestRow {
  variant: Variant;
  status: string;
  stage: Stage;
  sentAt: Date;
  repliedAt: Date | null;
  sender: string;
}

export interface VersionStats {
  sent: number;
  delivered: number;
  bounced: number;
  replied: number;
  interested: number;
  optedOut: number;
  /** Shares of delivered emails, except bounceRate which is a share of sent. 0-1. */
  replyRate: number;
  /** 95% range the true reply rate plausibly sits in. */
  replyLow: number;
  replyHigh: number;
  interestedRate: number;
  bounceRate: number;
  optOutRate: number;
  /** Median hours from send to reply; null when no reply has a recorded time. */
  medianReplyHours: number | null;
}

export type Verdict = 'A' | 'B' | 'tie' | 'too_early';

export interface AbReport {
  A: VersionStats;
  B: VersionStats;
  verdict: Verdict;
  /** Chance of a gap at least this big if the versions were really equal (Fisher's exact test, two-sided). */
  pValue: number;
  /** B's reply rate minus A's, with its 95% range. */
  diff: number;
  diffLow: number;
  diffHigh: number;
  /** Delivered emails per version needed to confirm a gap this size. Null when the rates are equal. */
  neededPerVersion: number | null;
  /** Sent in the last 3 days with no answer yet. */
  stillWaiting: number;
  bySender: { sender: string; A: { delivered: number; replied: number }; B: { delivered: number; replied: number } }[];
}

const rate = (n: number, d: number) => (d ? n / d : 0);

/** Wilson score interval: behaves at small counts, where the textbook formula gives nonsense like "0% to 0%". */
export function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n;
  const d = 1 + (Z * Z) / n;
  const mid = (p + (Z * Z) / (2 * n)) / d;
  const half = (Z * Math.sqrt((p * (1 - p)) / n + (Z * Z) / (4 * n * n))) / d;
  return [k === 0 ? 0 : Math.max(0, mid - half), k === n ? 1 : Math.min(1, mid + half)];
}

/** Two-sided Fisher exact test on k1/n1 vs k2/n2. Exact at any size, so it is safe for a 50-person send. */
export function fisherExact(k1: number, n1: number, k2: number, n2: number): number {
  const n = n1 + n2;
  const k = k1 + k2;
  if (!n1 || !n2) return 1;
  const lf = [0];
  for (let i = 1; i <= n; i++) lf.push(lf[i - 1] + Math.log(i));
  const choose = (a: number, b: number) => lf[a] - lf[b] - lf[a - b];
  const prob = (x: number) => Math.exp(choose(n1, x) + choose(n2, k - x) - choose(n, k));
  const seen = prob(k1);
  let p = 0;
  for (let x = Math.max(0, k - n2); x <= Math.min(k, n1); x++) {
    const px = prob(x);
    if (px <= seen * (1 + 1e-9)) p += px;
  }
  return Math.min(1, p);
}

/** Per-version sample size to detect p1 vs p2 with 95% confidence and 80% power. */
export function neededPerVersion(p1: number, p2: number): number | null {
  if (p1 === p2) return null;
  return Math.ceil(((Z + 0.84) ** 2 * (p1 * (1 - p1) + p2 * (1 - p2))) / (p1 - p2) ** 2);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const hasReplied = (r: TestRow) => r.status === 'REPLIED';

function versionStats(rows: TestRow[]): VersionStats {
  const sent = rows.length;
  const bounced = rows.filter((r) => r.status === 'BOUNCED').length;
  const delivered = sent - bounced;
  const replied = rows.filter(hasReplied).length;
  // Counted only with a reply, so a stage set for some other reason does not credit the email.
  const interested = rows.filter((r) => hasReplied(r) && POSITIVE_STAGES.includes(r.stage)).length;
  const optedOut = rows.filter((r) => r.status === 'OPTED_OUT').length;
  const [replyLow, replyHigh] = wilson(replied, delivered);
  return {
    sent,
    delivered,
    bounced,
    replied,
    interested,
    optedOut,
    replyRate: rate(replied, delivered),
    replyLow,
    replyHigh,
    interestedRate: rate(interested, delivered),
    bounceRate: rate(bounced, sent),
    optOutRate: rate(optedOut, delivered),
    medianReplyHours: median(rows.filter((r) => hasReplied(r) && r.repliedAt).map((r) => (r.repliedAt!.getTime() - r.sentAt.getTime()) / 3_600_000)),
  };
}

export function abReport(rows: TestRow[], now = new Date()): AbReport {
  const A = versionStats(rows.filter((r) => r.variant === 'A'));
  const B = versionStats(rows.filter((r) => r.variant === 'B'));
  const pValue = fisherExact(A.replied, A.delivered, B.replied, B.delivered);
  const diff = B.replyRate - A.replyRate;
  const enough = A.delivered >= MIN_PER_VERSION && B.delivered >= MIN_PER_VERSION;
  const verdict: Verdict = !enough ? 'too_early' : pValue < 0.05 ? (diff > 0 ? 'B' : 'A') : 'tie';

  const senders = [...new Set(rows.map((r) => r.sender))].sort();
  const cell = (sender: string, v: Variant) => {
    const mine = rows.filter((r) => r.sender === sender && r.variant === v && r.status !== 'BOUNCED');
    return { delivered: mine.length, replied: mine.filter(hasReplied).length };
  };
  return {
    A,
    B,
    verdict,
    pValue,
    diff,
    // Newcombe's interval, built from the two Wilson ranges.
    diffLow: diff - Math.hypot(B.replyRate - B.replyLow, A.replyHigh - A.replyRate),
    diffHigh: diff + Math.hypot(B.replyHigh - B.replyRate, A.replyRate - A.replyLow),
    neededPerVersion: A.delivered && B.delivered ? neededPerVersion(A.replyRate, B.replyRate) : null,
    stillWaiting: rows.filter((r) => r.status === 'SENT' && now.getTime() - r.sentAt.getTime() < SETTLE_DAYS * DAY).length,
    bySender: senders.map((sender) => ({ sender, A: cell(sender, 'A'), B: cell(sender, 'B') })),
  };
}
