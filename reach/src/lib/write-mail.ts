import type { Contact, User } from '@prisma/client';
import { z } from 'zod';
import { mayWriteFirst } from './approval';
import { claim, gmailRefused, withGmail } from './conversation';
import { andOthers, tidyCopies, type Copies } from './copies';
import { prisma } from './db';
import { assertSameDraft, dropDraft, leftOver } from './draft-slot';
import { getCampaign, recordSent, UNCONFIRMED } from './engine';
import { GmailError } from './gmail';
import { HttpError } from './http';
import { isAuto } from './kind';
import { assertFits, forgetFiles, pickedFiles } from './mail-files';
import { buildMime, toBase64Url } from './mime';
import { withForward } from './quote';
import { signed } from './signature';
import { letterHtml, letterText } from './letter';
import { appendFooter } from './template';

export interface NewMail {
  /** Made up once per draft, so the same one can't go out twice. */
  id: string;
  to: readonly string[];
  subject: string;
  text: string;
  copies: Copies;
  files: readonly string[];
  /** With their signature under it. */
  sign?: boolean;
  /** An email in their own Gmail that goes along under the text. */
  forward?: { id: string };
  /** The last save of its Gmail draft that window knows of. */
  draft?: string;
}
/** What a sent email comes back with. `draftLeft` when its draft is still in Gmail. */
export interface Sent { to: string; draftLeft?: boolean }
const address = z.string().trim().toLowerCase().max(254).pipe(z.email());
/** What a new email is made of, whether it goes now or later. One address used to come as plain text. */
export const newMailFields = {
  id: z.uuid(),
  to: z.preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(address).min(1, 'Who is it to?').max(25, 'Up to 25 people')),
  subject: z.string().trim().max(300).default(''),
  forward: z.object({ id: z.string().regex(/^\w{1,64}$/), from: z.string().max(300).default(''), files: z.array(z.string().max(300)).max(100).default([]) }).optional(),
};
export const hasWords = (m: { text: string; forward?: { id: string } }) => !!m.text || !!m.forward;

const UNSENT: Contact['status'][] = ['PENDING', 'SKIPPED', 'INVALID', 'ERROR'];

/** Whether this person may write to a contact in their own words. Pauses and the daily limit are for automatic emails, so they don't count here. */
async function assertMayWrite(user: User, c: Contact & { assignedTo: { name: string; email: string } | null; batch: { approval: string } | null }): Promise<void> {
  if (c.status === 'OPTED_OUT') throw new HttpError(409, 'They asked not to be emailed again');
  if (c.status === 'BOUNCED') throw new HttpError(409, 'This address bounced, so nothing would arrive');
  if (c.assignedToId !== user.id) throw new HttpError(409, c.assignedTo ? `${c.assignedTo.name || c.assignedTo.email} is POC for them. Tag them in the team chat instead` : 'They are on the contact list without a POC. Give them one on the Contacts page first');
  if (['IN_REVIEW', 'QUEUED', 'SENDING'].includes(c.status)) throw new HttpError(409, 'The template is already on its way to them. Take it back first if you want to write your own');
  if (!UNSENT.includes(c.status)) return;
  if (!mayWriteFirst(await getCampaign(c.kind), user, c)) throw new HttpError(409, isAuto(c.kind) ? 'First emails to your contacts need a team lead to approve them. Use the template, or ask your lead to write' : 'First emails need a team lead to approve them. Open the contact and press Ask a lead', 'E_NEEDS_APPROVAL');
}

/** The contacts among these people, once it is sure this person may write to them. `first` is the one who hears from the team for the first time. */
export async function assertMayWriteTo(user: User, to: readonly string[]) {
  const contacts = await prisma.contact.findMany({ where: { OR: to.map((email) => ({ email: { equals: email, mode: 'insensitive' as const } })) }, include: { assignedTo: { select: { name: true, email: true } }, batch: { select: { approval: true } } } });
  for (const c of contacts) await assertMayWrite(user, c);
  const first = contacts.filter((c) => UNSENT.includes(c.status));
  if (first.length > 1) throw new HttpError(409, `${first.length} of them are contacts nobody has emailed yet. Write to those one at a time, so SPARK can tell who answers`);
  return { contacts, first: first[0] ?? null };
}

/** A new email in your own words, from your own Gmail. To a contact of yours it counts as their first email, so the template won't go out as well and their answer is tracked. */
export async function writeNew(user: User, m: NewMail): Promise<Sent> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  const to = [...new Set(m.to)];
  const { first: contact } = await assertMayWriteTo(user, to);
  const picked = await pickedFiles(user.id, m.files);
  const others = tidyCopies(m.copies, [...to, user.email]);
  const campaign = contact ? await getCampaign(contact.kind) : null;
  const words = await signed(user.id, m.text, !!m.sign);
  const text = campaign?.footer ? appendFooter(words, campaign.mailingAddress) : words;

  return withGmail(user, async (gmail) => {
    await assertSameDraft(user.id, gmail, `new.${m.id}`, m.draft);
    const { files: along, ...letter } = m.forward ? await withForward(text, gmail, m.forward.id, user) : { text: letterText(text), html: letterHtml(text), files: [] };
    const files = [...picked, ...along];
    assertFits(files.map((f) => ({ size: f.data.length })));
    const raw = toBase64Url(buildMime({ fromName: user.name || user.email, fromEmail: user.email, to, ...others, files, subject: m.subject.replace(/\s+/g, ' ').trim(), ...letter, personal: true }));
    const key = `new:${user.id}:${m.id}`;
    if (!(await claim(key, user.id))) throw new HttpError(409, 'This was already sent. Check your Sent folder', 'E_ALREADY_SENDING');
    const free = () => prisma.processedMessage.deleteMany({ where: { id: key } });
    if (contact) {
      const mine = await prisma.contact.updateMany({ where: { id: contact.id, assignedToId: user.id, status: contact.status }, data: { status: 'SENDING', batchId: null, variant: null, errorNote: null } });
      if (!mine.count) {
        await free();
        throw new HttpError(409, 'Something changed about this contact. Try again');
      }
    }
    let sent: { id: string; threadId: string };
    try {
      sent = await gmail.send(raw);
    } catch (e) {
      const unsure = e instanceof GmailError && e.kind === 'ambiguous';
      if (contact) await prisma.contact.update({ where: { id: contact.id }, data: unsure ? { status: 'ERROR', errorNote: `${UNCONFIRMED}. Check the Sent folder.` } : { status: contact.status, batchId: contact.batchId, variant: contact.variant, errorNote: contact.errorNote } });
      await gmailRefused(user, e, key);
      throw e;
    }
    const dropping = dropDraft(user.id, gmail, `new.${m.id}`);
    if (contact) await recordSent(user, contact, sent);
    await forgetFiles(user.id, m.files);
    return { to: andOthers(to[0], { cc: [...to.slice(1), ...others.cc], bcc: others.bcc }), ...leftOver(await dropping) };
  });
}
