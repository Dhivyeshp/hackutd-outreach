export const KINDS = ['FACULTY', 'SPONSOR', 'LOGISTICS'] as const;
export type Kind = (typeof KINDS)[number];

/** The lists the queue may email by itself. Logistics writes to its vendors by hand, so nothing of theirs is ever queued. */
export const AUTO_KINDS = ['FACULTY', 'SPONSOR'] as const satisfies readonly Kind[];
export const isAuto = (kind: Kind): kind is (typeof AUTO_KINDS)[number] => (AUTO_KINDS as readonly Kind[]).includes(kind);

export const KIND_LABEL: Record<Kind, string> = { FACULTY: 'Faculty', SPONSOR: 'Sponsors', LOGISTICS: 'Vendors' };

/** Which HackUTD team runs each list. */
export const TEAM: Record<Kind, { name: string; does: string }> = {
  FACULTY: { name: 'Marketing', does: 'Faculty emails' },
  SPONSOR: { name: 'Industry', does: 'Sponsorships' },
  LOGISTICS: { name: 'Logistics', does: 'Food, swag and in-kind' },
};

/** For use in front of a noun: "sponsor contacts". */
export const KIND_ADJ: Record<Kind, string> = { FACULTY: 'Faculty', SPONSOR: 'Sponsor', LOGISTICS: 'Vendor' };

/** Campaign row id for each kind. Faculty keeps the original "default" row. */
const CAMPAIGN_ID: Record<Kind, string> = { FACULTY: 'default', SPONSOR: 'sponsor', LOGISTICS: 'logistics' };
export const campaignIdFor = (kind: Kind): string => CAMPAIGN_ID[kind];

export const parseKind = (v: string | null | undefined): Kind => KINDS.find((k) => k === v) ?? 'FACULTY';

/** Whether a contact is a company, not a professor. */
export const byCompany = (kind: Kind): boolean => kind !== 'FACULTY';
