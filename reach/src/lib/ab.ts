import type { CampaignContent } from './compose';

export type Variant = 'A' | 'B';

/** The campaign fields an A/B test needs. Version A is the normal subject/body/htmlBody. */
export interface AbCampaign extends CampaignContent {
  abEnabled: boolean;
  abPercentB: number;
  bSubject: string | null;
  bBody: string | null;
  bHtmlBody: string | null;
}

/** FNV-1a: a small stable string hash, so a contact always lands in the same version. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Which version a contact gets. Depends only on the contact id and the split, so previews match what is sent. */
export const pickVariant = (contactId: string, percentB: number): Variant => (hash(contactId) % 100 < percentB ? 'B' : 'A');

/** Version B needs its own subject and text. If it is missing, everyone gets A rather than a broken email. */
export const hasVersionB = (c: AbCampaign): boolean => !!c.bSubject?.trim() && !!c.bBody?.trim();

/** True when the test is on and B is ready, i.e. results are being collected. */
export const abActive = (c: AbCampaign): boolean => c.abEnabled && hasVersionB(c);

/** A batch deals versions out up front for an exact split; `dealt` is that version. Without one, fall back to the hash. */
export const variantFor = (c: AbCampaign, contactId: string, dealt?: string | null): Variant => {
  if (!abActive(c)) return 'A';
  return dealt === 'A' || dealt === 'B' ? dealt : pickVariant(contactId, c.abPercentB);
};

/** The subject/body/HTML to render for a version. B with no HTML is a plain-text email. */
export function contentFor(c: AbCampaign, variant: Variant): CampaignContent {
  if (variant === 'A') return c;
  return { subject: c.bSubject ?? c.subject, body: c.bBody ?? c.body, htmlBody: c.bHtmlBody?.trim() ? c.bHtmlBody : null, mailingAddress: c.mailingAddress, footer: c.footer };
}
