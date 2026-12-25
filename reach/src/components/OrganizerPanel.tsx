'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { KIND_ADJ, type Kind } from '@/lib/kind';
import { useKind } from './KindContext';
import { Keys, useKeys } from './Mailbox';
import { ConnectGmailButton } from './SignInButton';
import { Loading, Notice, ago, linkCls, plural } from './ui';

interface Who {
  id: string;
  email: string;
  name: string;
  company: string;
  uni: string;
}
interface Data {
  user: { name: string; email: string; role: string; gmailConnected: boolean; paused: boolean; pausedReason: string | null; pausedKinds: Kind[] };
  stats: { assigned: number; pending: number; review: number; queued: number; sent: number; replied: number; bounced: number; optedOut: number; errors: number; sentLast24h: number };
  limits: { cap: number; remaining: number };
  globalPaused: string | null;
  answer: { name: string; asked: number; approved: number; note: string; by: string } | null;
  fresh: { total: number; rows: Who[] };
  replies: { total: number; rows: (Who & { lastReplyAt: string | null; lastReply: string; answeredAt: string | null })[] };
  followUps: { total: number; rows: (Who & { sentAt: string; followedUpAt: string | null; followUps: number })[] };
  chats: (Who & { tagged: boolean; by: string; body: string; at: string })[];
}
interface Row {
  id: string;
  who: string;
  what: string;
  when: string;
  /** Waiting on this person, so it stands out like an unread email. */
  unread?: boolean;
}
interface Split {
  id: 'chat' | 'replies' | 'due' | 'new';
  label: string;
  total: number;
  rows: Row[];
  empty: string;
}
const orgOf = (w: Who) => w.company || w.uni || w.name || w.email;

function splitsOf({ chats, replies, followUps, fresh }: Data): Split[] {
  return [
    { id: 'replies', label: 'Replies', total: replies.total, empty: 'No replies waiting for you.', rows: replies.rows.map((r) => ({ id: r.id, who: orgOf(r), what: r.answeredAt ? 'You answered. How did it go?' : r.lastReply || `${r.name || r.email} wrote back`, when: r.lastReplyAt ? ago(r.lastReplyAt) : '', unread: !r.answeredAt })) },
    { id: 'due', label: 'Follow-ups', total: followUps.total, empty: 'Nobody needs a follow-up today.', rows: followUps.rows.map((r) => ({ id: r.id, who: orgOf(r), what: r.followUps ? 'Still quiet after one follow-up' : 'No answer to your first email', when: ago(r.followedUpAt ?? r.sentAt) })) },
    { id: 'new', label: 'New', total: fresh.total, empty: 'Everyone on your list has heard from you.', rows: fresh.rows.map((r) => ({ id: r.id, who: orgOf(r), what: [r.name !== orgOf(r) && r.name, r.email !== orgOf(r) && r.email].filter(Boolean).join(', '), when: '' })) },
    { id: 'chat', label: 'Team chat', total: chats.length, empty: 'No new messages from the team.', rows: chats.map((c) => ({ id: c.id, who: orgOf(c), what: `${c.by}${c.tagged ? ' tagged you' : ''}: ${c.body}`, when: ago(c.at), unread: c.tagged })) },
  ];
}

/** Home is an inbox of what's waiting on you, split by kind of work and worked through from the keyboard. */
export function OrganizerPanel() {
  const { kind } = useKind();
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [picked, setPicked] = useState<Split['id'] | null>(null);
  const [cursor, setCursor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const row = useRef<HTMLAnchorElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/organizer/stats?kind=${kind}`));
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    }
  }, [kind]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, [load]);

  const splits = data ? splitsOf(data) : [];
  // Being tagged comes first, then the leftmost tab with something in it.
  const open = splits.find((s) => s.id === picked) ?? (data?.chats.some((c) => c.tagged) ? splits[3] : splits.find((s) => s.total)) ?? splits[0];
  const rows = open?.rows ?? [];
  const at = Math.min(cursor, Math.max(rows.length - 1, 0));
  const show = (id: Split['id']) => {
    setPicked(id);
    setCursor(0);
  };
  const move = (by: number) => {
    setCursor(Math.max(0, Math.min(rows.length - 1, at + by)));
    // Focus follows, so Enter opens this row even if a tab was clicked just before.
    requestAnimationFrame(() => row.current?.focus());
  };
  const turn = (by: number) => open && show(splits[(splits.indexOf(open) + by + splits.length) % splits.length].id);
  const go = rows[at] && (() => router.push(`/c/${rows[at].id}`));
  useKeys({ j: () => move(1), arrowdown: () => move(1), k: () => move(-1), arrowup: () => move(-1), arrowright: () => turn(1), arrowleft: () => turn(-1), enter: go, o: go });

  const list = KIND_ADJ[kind].toLowerCase();
  async function act(action: 'test' | 'pause' | 'resume') {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ sentTo?: string }>('/api/organizer/actions', { body: { action, kind } });
      setMsg({ tone: 'green', text: action === 'test' ? `Test sent to ${r.sentTo}. If it isn't in your inbox within a minute, check spam.` : action === 'pause' ? `Your ${list} emails are paused.` : `Your ${list} emails are running again.` });
      await load();
    } catch (e) {
      setMsg({ tone: 'red', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }
  if (!data || !open) return <div className="p-6">{msg ? <Notice tone="red">{msg.text}</Notice> : <Loading what="page" />}</div>;

  const { user, stats, limits, answer } = data;
  const kindPaused = user.pausedKinds.includes(kind);
  const ownPause = user.paused && user.pausedReason === 'manual';
  const delivered = stats.sent - stats.bounced;
  const clear = splits.every((s) => !s.total);
  const notices: ReactNode[] = [
    data.globalPaused !== null && <Notice key="all" tone="red">All sending is paused{data.globalPaused ? `: ${data.globalPaused}` : ''}. An admin can resume it on the Results page.</Notice>,
    (user.paused || kindPaused) && <Notice key="own">Your {list} emails are paused{user.paused && user.pausedReason && user.pausedReason !== 'manual' ? `: ${user.pausedReason}` : ''}.</Notice>,
    answer && (
      <Notice key="answer" tone={answer.approved ? 'green' : 'amber'}>
        {answer.by} {answer.approved ? `approved ${answer.approved} of your ${plural(answer.asked, 'email')}` : `sent back your ${plural(answer.asked, 'email')}`} ({answer.name}).{answer.note && ` "${answer.note}"`}
        {answer.approved < answer.asked && " The ones that came back are on Contacts, ready to pick again once that's sorted."}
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
      <h1 className="sr-only">Home</h1>
      <div role="tablist" aria-label="What needs you" className="flex shrink-0 gap-7 overflow-x-auto px-4 pb-3 pt-5 md:px-11">
        {splits.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={s === open} onClick={() => show(s.id)} className={`whitespace-nowrap font-display text-xl tracking-[-0.03em] ${s === open ? 'font-bold' : 'text-[#767676] hover:text-ink'}`}>
            {s.label}
            {s.total > 0 && <span className={`ml-1.5 text-sm tabular-nums tracking-normal ${s === open ? 'text-scarlet' : ''}`}>{s.total}</span>}
          </button>
        ))}
      </div>
      {notices.length > 0 && <div className="shrink-0 space-y-2 px-4 pb-3 md:px-11">{notices}</div>}

      <div role="tabpanel" aria-label={open.label} className="min-h-0 flex-1 overflow-y-auto">
        {open.id === 'new' && open.total > 0 && (
          <p className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm md:px-11">
            <Link href="/contacts" className="inline-flex h-9 items-center rounded-[3px] bg-ink px-3.5 font-medium text-white hover:bg-[#3a3a3a]">Choose who to email</Link>
            <Link href="/review" className={linkCls}>Read the emails first</Link>
          </p>
        )}
        {rows.map((r, i) => (
          <Link
            key={r.id}
            ref={i === at ? row : undefined}
            href={`/c/${r.id}`}
            data-current={i === at || undefined}
            onMouseMove={() => i !== at && setCursor(i)}
            className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 px-4 py-2.5 text-[15px] outline-none sm:grid-cols-[13rem_minmax(0,1fr)_auto] md:px-11 ${i === at ? 'bg-blush shadow-[inset_3px_0_var(--color-scarlet)]' : ''}`}
          >
            <span className={`truncate ${r.unread ? 'font-bold' : ''}`}>{r.who}</span>
            <span className={`truncate max-sm:order-last max-sm:col-span-2 ${r.unread ? '' : 'text-muted'}`}>{r.what}</span>
            <span className="text-sm tabular-nums text-muted">{r.when}</span>
          </Link>
        ))}
        {open.total > rows.length && <p className="px-4 py-3 text-sm text-muted md:px-11">{open.total - rows.length} more show up as you work through these.</p>}
        {!rows.length && (
          <div className={`relative isolate flex h-full min-h-64 flex-col items-center justify-center overflow-hidden px-6 text-center ${clear ? 'pb-[30%]' : 'pb-16'}`}>
            {/* An empty inbox earns the full brand gradient. */}
            {clear && <div aria-hidden className="absolute inset-0 -z-10"><div className="drift size-full bg-[url(/brand/gradient.webp)] bg-[length:100%_100%]" /></div>}
            {clear && <p className="font-display text-4xl font-bold tracking-[-0.04em]">{stats.assigned ? "You're all caught up" : 'Nothing here yet'}</p>}
            <p className="mt-2">{!clear ? open.empty : stats.assigned ? 'Replies and follow-ups land here as they come due.' : `Your team lead hasn't given you any ${list} contacts yet.`}</p>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-1 border-t border-line px-4 py-2.5 text-sm text-muted md:px-11">
        <Keys items={[['J', 'down'], ['K', 'up'], ['Enter', 'open'], ['→', 'next tab']]} />
        <span className="ml-auto max-sm:ml-0">
          {stats.sent.toLocaleString()} sent, {stats.replied.toLocaleString()} replied{delivered > 0 && ` (${((stats.replied / delivered) * 100).toFixed(0)}%)`}
          {stats.review > 0 && `, ${stats.review} waiting for approval`}
          {stats.queued > 0 && `, ${stats.queued} going out`}
          {stats.bounced + stats.errors > 0 && `, ${stats.bounced + stats.errors} didn't arrive`}. {plural(limits.remaining, 'email')} left today.
        </span>
        {user.gmailConnected && (
          <>
            <button type="button" className="hover:text-ink hover:underline disabled:opacity-45" disabled={busy} onClick={() => act('test')}>Send myself a test</button>
            {kindPaused || ownPause ? (
              <button type="button" className="font-semibold text-ink underline" disabled={busy} onClick={() => act('resume')}>Resume my emails</button>
            ) : (
              <button type="button" className="hover:text-ink hover:underline disabled:opacity-45" disabled={busy || user.paused} onClick={() => act('pause')}>Pause my emails</button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
