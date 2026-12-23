export type Kind = 'FACULTY' | 'SPONSOR';

export const KINDS: readonly Kind[] = ['FACULTY', 'SPONSOR'];

export const KIND_LABEL: Record<Kind, string> = { FACULTY: 'Faculty', SPONSOR: 'Sponsors' };

/** Which HackUTD team runs each list. */
export const TEAM: Record<Kind, { name: string; does: string }> = {
  FACULTY: { name: 'Marketing', does: 'Faculty emails' },
  SPONSOR: { name: 'Industry', does: 'Sponsorships' },
};

/** For use in front of a noun: "sponsor contacts". */
export const KIND_ADJ: Record<Kind, string> = { FACULTY: 'Faculty', SPONSOR: 'Sponsor' };

/** Campaign row id for each kind. Faculty keeps the original "default" row. */
export const campaignIdFor = (kind: Kind): string => (kind === 'SPONSOR' ? 'sponsor' : 'default');

export const parseKind = (v: string | null | undefined): Kind => (v === 'SPONSOR' ? 'SPONSOR' : 'FACULTY');
