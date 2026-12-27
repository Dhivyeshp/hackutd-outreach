import { requireUser } from '@/lib/auth';
import { parseKind } from '@/lib/kind';
import { fileInfo, inShort } from '@/lib/chat-files';
import { prisma } from '@/lib/db';
import { dueNow, REPLIES_WAITING } from '@/lib/follow-up';
import { waitReason } from '@/lib/delivery';
import { getCampaign } from '@/lib/engine';
import { handle, ok } from '@/lib/http';
import { unreadMailChats } from '@/lib/mail-chat';
import { nextMorning, readyFor } from '@/lib/ready';
import { inSendWindow } from '@/lib/scheduler';
import { failedCount, settledContacts } from '@/lib/scheduled';
import { senderState } from '@/lib/senders';
import { assertTeam, teamsOf } from '@/lib/roles';
import { getGlobalPause } from '@/lib/settings';
import { allOrganizerStats, remainingForUser } from '@/lib/stats';

const WHO = { id: true, email: true, name: true, company: true, uni: true, title: true, stage: true, notes: true } as const;
/** The inbox shows the first ones; the counts are for all of them. */
const SHOW = 25;

export const GET = handle(async (req: Request) => {
  const user = await requireUser();
  const kind = parseKind(new URL(req.url).searchParams.get('kind'));
  assertTeam(user, kind);
  const now = new Date();
  const isFresh = { assignedToId: user.id, kind, status: 'PENDING', stage: 'NEW' } as const;
  const settled = await settledContacts(user.id);
  const [stats, limits, global, freshCount, fresh, replies, replyCount, due, dueCount, unread, lastAsk, mailChats, approved, campaign, failed] = await Promise.all([
    allOrganizerStats([user.id], now, kind),
    remainingForUser(user),
    getGlobalPause(),
    prisma.contact.count({ where: isFresh }),
    prisma.contact.findMany({ where: isFresh, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: SHOW, select: WHO }),
    prisma.contact.findMany({
      where: { AND: [{ assignedToId: user.id, kind }, REPLIES_WAITING, { NOT: settled }] },
      orderBy: { lastReplyAt: { sort: 'asc', nulls: 'last' } },
      take: SHOW,
      select: { ...WHO, lastReplyAt: true, lastReply: true, answeredAt: true },
    }),
    prisma.contact.count({ where: { AND: [{ assignedToId: user.id, kind }, REPLIES_WAITING, { NOT: settled }] } }),
    prisma.contact.findMany({ where: { AND: [{ assignedToId: user.id, kind }, dueNow(now), { NOT: settled }] }, orderBy: { sentAt: 'asc' }, take: SHOW, select: { ...WHO, sentAt: true, followedUpAt: true, followUps: true } }),
    prisma.contact.count({ where: { AND: [{ assignedToId: user.id, kind }, dueNow(now), { NOT: settled }] } }),
    // Across all their teams, not just the one on screen: a tag can be about anyone there.
    prisma.notice.findMany({
      where: { userId: user.id, readAt: null, contact: { kind: { in: teamsOf(user) } } },
      orderBy: { comment: { createdAt: 'desc' } },
      take: 100,
      select: { tagged: true, contact: { select: WHO }, comment: { select: { files: fileInfo, body: true, createdAt: true, author: { select: { name: true, email: true } } } } },
    }),
    prisma.batch.findFirst({
      where: { createdById: user.id, kind, asked: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, approval: true, asked: true, approved: true, note: true, decidedAt: true, decidedBy: { select: { name: true, email: true } } },
    }),
    // About their own Gmail, so not for a super admin looking on.
    user.viewed ? [] : unreadMailChats(user.id),
    prisma.batch.findMany({
      where: { kind, ...readyFor(user.id, now) },
      orderBy: { decidedAt: 'asc' },
      take: 20,
      select: { id: true, name: true, note: true, asked: true, sendAt: true, decidedBy: { select: { name: true, email: true } }, _count: { select: { contacts: { where: { assignedToId: user.id, status: { in: ['IN_REVIEW', 'QUEUED'] } } } } } },
    }),
    getCampaign(kind),
    failedCount(user.id),
  ]);
  // One line per contact, with its newest message.
  const chats = unread.filter((n, i) => unread.findIndex((x) => x.contact.id === n.contact.id) === i);
  // What the lead said about the latest request, until the next request or two weeks pass. A plain yes needs no notice.
  const answered = lastAsk?.decidedAt && Date.now() - lastAsk.decidedAt.getTime() < 14 * 86_400_000 && (lastAsk.approved < lastAsk.asked || lastAsk.note) && !approved.some((b) => b.id === lastAsk.id) ? lastAsk : null;
  return ok({
    failed,
    answer: answered && { name: answered.name, asked: answered.asked, approved: answered.approved, note: answered.note, by: answered.decidedBy?.name || answered.decidedBy?.email || 'A lead' },
    user: { name: user.name, email: user.email, role: user.role, gmailConnected: user.gmailConnected, paused: user.paused, pausedReason: user.pausedReason, pausedKinds: user.pausedKinds },
    ready: approved.map((b) => ({ id: b.id, name: b.name, note: b.note, asked: b.asked, count: b._count.contacts, sendAt: b.sendAt && b.sendAt > now ? b.sendAt : null, by: b.decidedBy?.name || b.decidedBy?.email || 'A lead' })),
    times: { morning: nextMorning(now, user.timezone), nowOk: inSendWindow(now, user.timezone), hold: waitReason({ ...senderState(user, kind), inWindow: true }, { globalPaused: global.paused ? '' : null, campaignActive: campaign.active }) },
    stats: { ...stats.get(user.id)!, review: Math.max(0, stats.get(user.id)!.review - approved.filter((b) => !b.sendAt || b.sendAt <= now).reduce((n, b) => n + b._count.contacts, 0)) },
    limits,
    globalPaused: global.paused ? global.reason : null,
    fresh: { total: freshCount, rows: fresh },
    replies: { total: replyCount, rows: replies },
    followUps: { total: dueCount, rows: due },
    mailChats,
    chats: chats.map((n) => ({
      ...n.contact,
      tagged: unread.some((x) => x.contact.id === n.contact.id && x.tagged),
      by: n.comment.author?.name || n.comment.author?.email || 'Someone who left',
      body: inShort(n.comment.body, n.comment.files),
      at: n.comment.createdAt,
    })),
  });
});
