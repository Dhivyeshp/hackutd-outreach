export const STAGES = ['NEW', 'REACHED_OUT', 'INTERESTED', 'CONFIRMED', 'GHOSTED', 'REJECTED'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABEL: Record<Stage, string> = {
  NEW: 'Not contacted',
  REACHED_OUT: 'Reached out',
  INTERESTED: 'Interested',
  CONFIRMED: 'Confirmed',
  GHOSTED: 'Ghosted',
  REJECTED: 'Rejected',
};

/** Already contacted by hand: only emailed when someone ticks "include already contacted". */
export const REPEAT_STAGES: readonly Stage[] = ['REACHED_OUT', 'GHOSTED'];
/** In a live conversation, or said no: the outreach template is never sent to these. */
export const NEVER_SEND_STAGES: readonly Stage[] = ['INTERESTED', 'CONFIRMED', 'REJECTED'];
/** A good outcome, used as the "interested" metric in A/B results. */
export const POSITIVE_STAGES: readonly Stage[] = ['INTERESTED', 'CONFIRMED'];

/** Map whatever the sheet's Status column says onto a stage. An unknown non-empty value counts as contacted, the safe side. */
export function normalizeStage(raw: string | undefined): Stage {
  const v = (raw ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (!v || /^(new|not contacted|not reached out|not started|todo|to do|pending)$/.test(v)) return 'NEW';
  if (/^not interested|reject|declin|^no$/.test(v)) return 'REJECTED';
  if (/confirm|sponsoring|signed/.test(v)) return 'CONFIRMED';
  if (/interest/.test(v)) return 'INTERESTED';
  if (/ghost|no response|no reply/.test(v)) return 'GHOSTED';
  return 'REACHED_OUT';
}
