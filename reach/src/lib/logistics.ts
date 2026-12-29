/** What Logistics looks for, and what it needs to know about each vendor. Safe to use in the browser. */
export const GROUPS = ['FOOD', 'SWAG', 'INKIND'] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_LABEL: Record<Group, string> = { FOOD: 'Food', SWAG: 'Swag', INKIND: 'In-kind' };
export const groupOf = (v: string): Group | null => GROUPS.find((g) => g === v) ?? null;

/** What a food vendor has to show before we order, from the team's onboarding doc. */
export const FOOD_CHECKS = [
  { id: 'experience', label: 'Has catered 300 or more meals' },
  { id: 'portions', label: 'Sent portion sizes' },
  { id: 'allergens', label: 'Sent an allergen sheet' },
  { id: 'packaging', label: 'Sent photos of the packaging' },
  { id: 'arrival', label: 'Promised an arrival window' },
] as const;
export const CHECK_IDS = FOOD_CHECKS.map((c) => c.id) as [string, ...string[]];

export const MEALS = ['Saturday lunch', 'Saturday dinner', 'Midnight snack', 'Sunday breakfast and coffee', 'Sunday lunch'];

/** Campaign row ids. The team's own row holds the follow-ups and the approval rule. */
export const starterId = (g: Group) => `logistics-${g.toLowerCase()}`;

const EVENT = "HackUTD, UT Dallas's student hackathon";
export const STARTERS: Record<Group, { subject: string; body: string }> = {
  FOOD: {
    subject: 'Inquiry to cater at HackUTD',
    body: `{{greeting}},

I'm {{sender_name}} from the Logistics team at ${EVENT}. We bring about 1,000 students to the UT Dallas campus for a weekend, and we're looking for a caterer for our meals. Could {{company}} be a fit?

Here is what we need:
- Individually wrapped meals for lunch or dinner
- One option with meat (chicken if possible) and one vegetarian option
- Gluten-free and vegan options if you have them
- Delivery to campus if you offer it

Could you send me a quote per meal, with portion sizes and allergen information? We can offer you a table at the event and a mention on our website and social media.

Thanks,
{{sender_name}}`,
  },
  SWAG: {
    subject: 'Quote for HackUTD swag',
    body: `{{greeting}},

I'm {{sender_name}} from the Logistics team at ${EVENT}. We're ordering swag for about 1,000 students and would like a quote from {{company}}.

Could you tell me:
- Your price for that quantity
- What you can customize, and what the design file should look like
- Whether we can get a sample and a mockup first
- How long production and shipping to Dallas take

Thanks,
{{sender_name}}`,
  },
  INKIND: {
    subject: '{{company}} at HackUTD',
    body: `{{greeting}},

I'm {{sender_name}} from ${EVENT}. More than 1,200 student developers join us for a 24-hour competition at The University of Texas at Dallas.

We're choosing a few brands to be in-kind sponsors, and we'd love to have {{company}}. You would send products, such as food or drinks, and we would hand them directly to students. We would also feature you at the event, in our emails and on social media.

Is this something you'd be interested in? I'm happy to share more details.

Thanks,
{{sender_name}}`,
  },
};

/** "Acme, Inc." and "acme" are the same company. */
export const companyKey = (s: string) =>
  s.toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/( (inc|llc|ltd|corp|co|corporation|company|incorporated))+$/, '').replace(/^the /, '').replace(/ /g, '');

/** What a vendor without an address is recognised by, so importing a sheet twice doesn't add them twice. */
export const vendorKey = (c: { company: string; name: string }) => `${companyKey(c.company)}|${c.name.trim().toLowerCase()}`;

const PHONE = /(?:\+?\d{1,2}[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/;
const LINK = /(?:https?:\/\/|www\.)\S+/i;
/** Splits a contact cell that has no address into a phone number, a link and whatever else it says. */
export function otherWays(cell: string): { phone: string; link: string; rest: string } {
  const link = LINK.exec(cell)?.[0] ?? '';
  const without = cell.replace(link, ' ');
  const phone = PHONE.exec(without)?.[0].trim() ?? '';
  return { phone, link, rest: without.replace(phone, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:|/-]+|[\s,;:|/-]+$/g, '') };
}
