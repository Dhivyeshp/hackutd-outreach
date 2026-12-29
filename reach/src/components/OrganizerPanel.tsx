'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { poll } from '@/lib/poll';
import { isAuto, KIND_ADJ, type Kind } from '@/lib/kind';
import { hush, say, SENT_EVENT } from '@/lib/outbox';
import type { Stage } from '@/lib/stage';
import { announceInbox, useKind } from './KindContext';
import { Keys } from './Mailbox';
import { MailRows, MailTabs, type MailRow, type RowAction } from './MailList';
import { ReadyNotice, type Ready, type Times } from './ReadyNotice';
import { ResumeBox } from './ResumeBox';
import { ConnectGmailButton } from './SignInButton';
import { Loading, Notice, ago, linkCls, plural } from './ui';

interface Who {
  id: string;
  email: string;
  name: string;
  company: string;
  uni: string;
  title: string;
  stage: Stage;
  notes: string;
}
interface Data {
  user: { name: string; email: string; role: string; gmailConnected: boolean; paused: boolean; pausedReason: string | null; pausedKinds: Kind[] };
  stats: { assigned: number; pending: number; review: number; queued: number; sent: number; replied: number; bounced: number; optedOut: number; errors: number; sentLast24h: number };
  limits: { cap: number; remaining: number };
  globalPaused: string | null;
  /** Scheduled emails that didn't go. */
  failed: number;
  ready: Ready[];
  times: Times;
  answer: { name: string; asked: number; approved: number; note: string; by: string } | null;
  fresh: { total: number; rows: Who[] };
  replies: { total: number; rows: (Who & { lastReplyAt: string | null; lastReply: string; answeredAt: string | null })[] };
  followUps: { total: number; rows: (Who & { sentAt: string; followedUpAt: string | null; followUps: number })[] };
  mailChats: { id: string; href: string; subject: string; tagged: boolean; by: string; body: string; at: string }[];
  chats: (Who & { tagged: boolean; by: string; body: string; at: string })[];
}
interface Split {
  id: 'chat' | 'replies' | 'due' | 'new';
  label: string;
  total: number;
  rows: MailRow[];
  empty: string;
}
const orgOf = (w: Who) => w.company || w.uni || w.name || w.email;
const base = (w: Who) => ({ id: w.id, tagging: { to: { contactId: w.id }, title: orgOf(w) }, who: orgOf(w), about: { org: w.company || w.uni, name: w.name, email: w.email, title: w.title, stage: w.stage, notes: w.notes } });

function splitsOf({ mailChats, chats, replies, followUps, fresh }: Data): Split[] {
  return [
    { id: 'replies', label: 'Replies', total: replies.total, empty: 'No replies waiting for you.', rows: replies.rows.map((r) => ({ ...base(r), what: r.answeredAt ? 'You answered. How did it go?' : r.lastReply || `${r.name || r.email} wrote back`, when: r.lastReplyAt ? ago(r.lastReplyAt) : '', unread: !r.answeredAt })) },
    { id: 'due', label: 'Follow-ups', total: followUps.total, empty: 'Nobody needs a follow-up today.', rows: followUps.rows.map((r) => ({ ...base(r), what: r.followUps ? 'Still quiet after one follow-up' : 'No answer to your first email', when: ago(r.followedUpAt ?? r.sentAt) })) },
    { id: 'new', label: 'New', total: fresh.total, empty: 'Everyone on your list has heard from you.', rows: fresh.rows.map((r) => ({ ...base(r), what: [r.name !== orgOf(r) && r.name, r.email !== orgOf(r) && r.email].filter(Boolean).join(', '), when: '' })) },
    { id: 'chat', label: 'Team chat', total: chats.length + mailChats.length, empty: 'No new messages from the team.', rows: [...chats.map((c) => ({ ...base(c), said: c })), ...mailChats.map((c) => ({ id: c.id, href: c.href, who: c.subject, said: c }))].sort((a, b) => b.said.at.localeCompare(a.said.at)).map(({ said, ...row }) => ({ ...row, what: `${said.by}${said.tagged ? ' tagged you' : ''}: ${said.body}`, when: ago(said.at), unread: said.tagged })) },
  ];
}

/** The inbox: what's waiting on you, split by kind of work and worked through from the keyboard. */
export function OrganizerPanel() {
  const { kind } = useKind();
  const [data, setData] = useState<Data | null>(null);
  const [picked, setPicked] = useState<Split['id'] | null>(null);
  const [resuming, setResuming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/organizer/stats?kind=${kind}`));
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [kind]);
  useEffect(() => {
    void load();
    const stop = poll(load, 15_000);
    window.addEventListener(SENT_EVENT, load);
    return () => {
      stop();
      window.removeEventListener(SENT_EVENT, load);
    };
  }, [load]);

  const splits = data ? splitsOf(data) : [];
  // Being tagged comes first, then the leftmost tab with something in it.
  const open = splits.find((s) => s.id === picked) ?? (data && [...data.chats, ...data.mailChats].some((c) => c.tagged) ? splits[3] : splits.find((s) => s.total)) ?? splits[0];
  const rows = open?.rows ?? [];
  async function put(id: string, action: 'answered' | 'later') {
    hush();
    try {
      await api(`/api/contacts/${id}`, { body: { action } });
      await load();
      announceInbox();
      say(action === 'later' ? 'Put off for 5 days.' : 'No reply needed. Got it.');
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    }
  }
  const actionsFor = (id: string): RowAction[] =>
    open?.id === 'due'
      ? [{ k: 'H', label: 'Not now', run: () => void put(id, 'later') }]
      : open?.id === 'replies' && data?.replies.rows.some((r) => r.id === id && !r.answeredAt)
        ? [{ k: 'E', label: 'No reply needed', run: () => void put(id, 'answered') }]
        : [];

  const list = KIND_ADJ[kind].toLowerCase();
  async function act(action: 'test' | 'pause') {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ sentTo?: string }>('/api/organizer/actions', { body: { action, kind } });
      setMsg({ tone: 'green', text: action === 'test' ? `Test sent to ${r.sentTo}. If it isn't in your inbox within a minute, check spam.` : `Your automatic ${list} emails are paused.` });
      await load();
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  if (!data || !open) return <div className="p-6">{msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="page" />}</div>;

  const { user, stats, limits, answer } = data;
  /** Logistics sends everything by hand, so none of the automatic part applies. */
  const auto = isAuto(kind);
  const kindPaused = user.pausedKinds.includes(kind);
  const ownPause = user.paused && user.pausedReason === 'manual';
  const delivered = stats.sent - stats.bounced;
  const clear = splits.every((s) => !s.total);
  const notices: ReactNode[] = [
    data.failed > 0 && <Notice key="failed" tone="red">{plural(data.failed, 'scheduled email')} didn&apos;t go out. <Link className={linkCls} href="/?box=scheduled">See why</Link></Notice>,
    ...data.ready.map((r) => (
      <ReadyNotice
        key={r.id}
        r={r}
        times={data.times}
        onDone={async (text) => {
          setMsg({ tone: 'green', text });
          await load();
          announceInbox();
        }}
        onError={(text) => setMsg({ tone: 'red', text })}
      />
    )),
    auto && data.globalPaused !== null && <Notice key="all" >Automatic emails are off for everyone{data.globalPaused ? `: ${data.globalPaused}` : ''}. You can still write and reply yourself.</Notice>,
    auto && (user.paused || kindPaused) && <Notice key="own">Your automatic {list} emails are paused{user.paused && user.pausedReason && user.pausedReason !== 'manual' ? `: ${user.pausedReason}` : ''}. You can still write and reply yourself.</Notice>,
    answer && (
      <Notice key="answer" tone={answer.approved ? 'green' : 'amber'}>
        {answer.by} {answer.approved ? `approved ${answer.approved} of your ${plural(answer.asked, 'email')}` : `sent back your ${plural(answer.asked, 'email')}`} ({answer.name}).{answer.note && ` "${answer.note}"`}
        {answer.approved < answer.asked && " The ones that came back are on Contacts, ready to pick again once that's sorted."}
        {!auto && answer.approved > 0 && ' Open them to write.'}
      </Notice>
    ),
    msg && <Notice key="msg" tone={msg.tone}>{msg.text}</Notice>,
    !user.gmailConnected && (
      <Notice key="gmail">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>Connect Gmail so your contacts hear from you, at {user.email}. Nothing can be sent from your inbox until then.</span>
          <ConnectGmailButton />
        </div>
      </Notice>
    ),
  ].filter(Boolean);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h1 className="sr-only">Needs you</h1>
      <MailTabs label="What needs you" items={splits} value={open.id} onChange={setPicked} />
      {notices.length > 0 && <div className="shrink-0 space-y-2 px-4 pb-3 md:px-6">{notices}</div>}

      <div role="tabpanel" aria-label={open.label} className="min-h-0 flex-1 overflow-y-auto">
        {auto && open.id === 'new' && open.total > 0 && (
          <p className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm md:px-6">
            <Link href="/contacts" className="inline-flex h-8 items-center rounded-[5px] bg-ink px-3.5 font-medium text-white hover:bg-[#3a3a3a]">Choose who to email</Link>
            <Link href="/review" className={linkCls}>Read the emails first</Link>
          </p>
        )}
        <MailRows key={open.id} rows={rows} actionsFor={actionsFor} />
        {open.total > rows.length && <p className="px-4 py-3 text-sm text-muted md:px-6">{open.total - rows.length} more show up as you work through these.</p>}
        {!rows.length && (
          <div className={`relative isolate flex h-full min-h-64 flex-col items-center justify-center overflow-hidden px-6 text-center ${clear ? 'pb-[30%]' : 'pb-16'}`}>
            {/* An empty inbox earns the full brand gradient. */}
            {clear && <div aria-hidden className="absolute inset-0 -z-10"><div className="drift size-full bg-[url(/brand/gradient.webp)] bg-[length:100%_100%]" /></div>}
            {clear && <p className="font-display text-4xl font-bold tracking-[-0.02em]">{stats.assigned ? "You're all caught up" : 'Nothing here yet'}</p>}
            <p className="mt-2">{!clear ? open.empty : stats.assigned ? 'Replies and follow-ups land here as they come due.' : `A team lead hasn't given you any ${list} contacts yet.`}</p>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2.5 text-xs text-muted md:px-6">
        <Keys items={[['J', 'down'], ['K', 'up'], ['↵', 'open'], ['→', 'next tab']]} />
        <span className="ml-auto max-sm:ml-0">
          {stats.sent.toLocaleString()} sent, {stats.replied.toLocaleString()} replied{delivered > 0 && ` (${((stats.replied / delivered) * 100).toFixed(0)}%)`}
          {stats.review > 0 && `, ${stats.review} waiting for approval`}
          {stats.queued > 0 && `, ${stats.queued} going out`}
          {stats.bounced + stats.errors > 0 && `, ${stats.bounced + stats.errors} didn't arrive`}.{auto && ` ${plural(limits.remaining, 'automatic email')} left today.`}
        </span>
        {auto && user.gmailConnected && (
          <>
            {resuming && (
              <ResumeBox
                title={`Turn on your automatic ${list} emails?`}
                query={`scope=me&kind=${kind}`}
                onResume={async (seen) => {
                  await api('/api/organizer/actions', { body: { action: 'resume', kind, seen } });
                  setMsg({ tone: 'green', text: `Your automatic ${list} emails are on again.` });
                  await load();
                }}
                onClose={() => setResuming(false)}
              />
            )}
            <button type="button" className="hover:text-ink hover:underline disabled:opacity-45" disabled={busy} onClick={() => act('test')}>Send myself a test</button>
            {kindPaused || ownPause ? (
              <button type="button" className="font-semibold text-ink underline" disabled={busy} onClick={() => setResuming(true)}>Turn on my automatic emails</button>
            ) : (
              <button type="button" className="hover:text-ink hover:underline disabled:opacity-45" disabled={busy || user.paused} onClick={() => act('pause')}>Pause my automatic emails</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
