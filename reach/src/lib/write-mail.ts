import type { Contact, User } from '@prisma/client';
import { needsApproval } from './approval';
import { claim, gmailRefused, withGmail } from './conversation';
import { andOthers, tidyCopies, type Copies } from './copies';
import { prisma } from './db';
import { getCampaign, recordSent, UNCONFIRMED } from './engine';
import { GmailError } from './gmail';
import { HttpError } from './http';
import { forgetFiles, pickedFiles } from './mail-files';
import { buildMime, toBase64Url } from './mime';
import { getGlobalPause } from './settings';
import { remainingForUser } from './stats';
import { appendFooter, textToHtml } from './template';

export interface NewMail {
  /** Made up once per draft, so the same one can't go out twice. */
  id: string;
  to: string;
  subject: string;
  text: string;
  copies: Copies;
  files: readonly string[];
}
const UNSENT: Contact['status'][] = ['PENDING', 'SKIPPED', 'INVALID', 'ERROR'];

/** Whether this person may write to a contact in their own words, with the same rules as the template. */
async function assertMayWrite(user: User, c: Contact & { assignedTo: { name: string; email: string } | null }): Promise<void> {
  if (c.status === 'OPTED_OUT') throw new HttpError(409, 'They asked not to be emailed again');
  if (c.status === 'BOUNCED') throw new HttpError(409, 'This address bounced, so nothing would arrive');
  if (c.assignedToId !== user.id) throw new HttpError(409, c.assignedTo ? `${c.assignedTo.name || c.assignedTo.email} is POC for them. Tag them in the team chat instead` : 'They are on the contact list without a POC. Give them one on the Contacts page first');
  if (['IN_REVIEW', 'QUEUED', 'SENDING'].includes(c.status)) throw new HttpError(409, 'The template is already on its way to them. Take it back first if you want to write your own');
  if (!UNSENT.includes(c.status)) return;
  if (needsApproval(await getCampaign(c.kind), user, c.kind)) throw new HttpError(409, 'First emails to your contacts need a team admin to approve them. Use the template, or ask your admin to write', 'E_NEEDS_APPROVAL');
  if ((await getGlobalPause()).paused) throw new HttpError(409, 'All sending to contacts is paused. A super admin can resume it on the Results page', 'E_PAUSED');
  if (user.paused || user.pausedKinds.includes(c.kind)) throw new HttpError(409, 'Your sending is paused. Resume it from the Inbox first', 'E_PAUSED');
  if ((await remainingForUser(user)).remaining < 1) throw new HttpError(409, "You've reached today's email limit", 'E_DAILY_LIMIT');
}

/** A new email in your own words, from your own Gmail. To a contact of yours it counts as their first email, so the template won't go out as well and their answer is tracked. */
export async function writeNew(user: User, m: NewMail): Promise<{ to: string }> {
  if (!user.gmailConnected || !user.encryptedRefreshToken) throw new HttpError(409, 'Connect Gmail first', 'E_GMAIL_NOT_CONNECTED');
  const contact = await prisma.contact.findFirst({ where: { email: { equals: m.to, mode: 'insensitive' } }, include: { assignedTo: { select: { name: true, email: true } } } });
  if (contact) await assertMayWrite(user, contact);
  const first = !!contact && UNSENT.includes(contact.status);
  const files = await pickedFiles(user.id, m.files);
  const others = tidyCopies(m.copies, [m.to, user.email]);
  const campaign = first ? await getCampaign(contact.kind) : null;
  const text = campaign?.footer ? appendFooter(m.text, campaign.mailingAddress) : m.text;
  const raw = toBase64Url(buildMime({ fromName: user.name || user.email, fromEmail: user.email, to: m.to, ...others, files, subject: m.subject.replace(/\s+/g, ' ').trim(), text, html: textToHtml(text) }));

  return withGmail(user, async (gmail) => {
    const key = `new:${user.id}:${m.id}`;
    if (!(await claim(key, user.id))) throw new HttpError(409, 'This was already sent. Check your Sent folder', 'E_ALREADY_SENDING');
    const free = () => prisma.processedMessage.deleteMany({ where: { id: key } });
    if (first) {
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
      if (first) await prisma.contact.update({ where: { id: contact.id }, data: unsure ? { status: 'ERROR', errorNote: `${UNCONFIRMED}. Check the Sent folder.` } : { status: contact.status, batchId: contact.batchId, variant: contact.variant, errorNote: contact.errorNote } });
      await gmailRefused(user, e, key);
      throw e;
    }
    if (first) await recordSent(user, contact, sent);
    await forgetFiles(user.id, m.files);
    return { to: andOthers(m.to, others) };
  });
}
