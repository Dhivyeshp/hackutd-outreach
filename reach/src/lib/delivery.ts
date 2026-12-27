import { minutesIntoDay } from './scheduler';
/** Plain-language delivery state for one email. Pure, so the wording is tested and shared by every screen. */
export type DeliveryState = 'review' | 'ready' | 'waiting' | 'sending' | 'accepted' | 'delivered' | 'replied' | 'bounced' | 'failed' | 'opted_out';

/** Bounces nearly always arrive within minutes, so a quiet day means it landed (inbox or spam, Gmail never says which). */
export const NO_BOUNCE_HOURS = 24;

export function deliveryState(c: { status: string; sentAt: Date | null; batch?: { approval: string } | null }, trackedAt: Date | null): DeliveryState | null {
  switch (c.status) {
    case 'IN_REVIEW':
      return c.batch?.approval === 'APPROVED' ? 'ready' : 'review';
    case 'QUEUED':
      return 'waiting';
    case 'SENDING':
      return 'sending';
    case 'SENT':
      // Needs a bounce check that ran after the waiting period, otherwise "no bounce" only means nobody looked.
      return c.sentAt && trackedAt && trackedAt.getTime() - c.sentAt.getTime() >= NO_BOUNCE_HOURS * 3_600_000 ? 'delivered' : 'accepted';
    case 'REPLIED':
      return 'replied';
    case 'BOUNCED':
      return 'bounced';
    case 'ERROR':
      return 'failed';
    case 'OPTED_OUT':
      return 'opted_out';
    default:
      return null;
  }
}

export interface SenderState {
  gmailConnected: boolean;
  disabled: boolean;
  paused: boolean;
  pausedReason: string | null;
  kindPaused: boolean;
  inWindow: boolean;
}
export interface SystemState {
  globalPaused: string | null;
  campaignActive: boolean;
}

/** Why this person cannot send at all. Their contacts are left out of a batch instead of sitting in a dead queue. */
export function hardBlock(s: SenderState): string | null {
  if (s.disabled) return 'account disabled';
  if (!s.gmailConnected) return "hasn't connected Gmail";
  return null;
}

/** Why queued mail is not moving right now. Null means it goes out on the next run. */
export function waitReason(s: SenderState, sys: SystemState): string | null {
  if (sys.globalPaused !== null) return `automatic emails are off for everyone${sys.globalPaused ? `: ${sys.globalPaused}` : ''}`;
  if (!sys.campaignActive) return 'automatic emails are off for this team. A lead can turn them on under Results';
  const hard = hardBlock(s);
  if (hard) return hard;
  if (s.paused) return `paused${s.pausedReason ? `: ${s.pausedReason}` : ''}`;
  if (s.kindPaused) return 'this list is paused for them';
  if (!s.inWindow) return 'outside 8am-7pm, goes out in the morning';
  return null;
}

export type JobHealth = 'ok' | 'late' | 'never';
/** The scheduler lives outside this app (cron-job.org), so a job that stops calling is the first thing to rule out. */
export function jobHealth(lastRun: Date | null, everyMinutes: number, now = new Date()): JobHealth {
  if (!lastRun) return 'never';
  const quiet = (now.getTime() - lastRun.getTime()) / 60_000;
  // Nights are off, so a gap only counts from this morning unless it is a whole day.
  const today = minutesIntoDay(now);
  return quiet > 24 * 60 || (today !== null && Math.min(quiet, today) > everyMinutes * 3) ? 'late' : 'ok';
}
