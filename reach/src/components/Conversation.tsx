'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { draftOf, saveDraft, say, SENT_EVENT, sendSoon, useOutbox } from '@/lib/outbox';
import type { Kind } from '@/lib/kind';
import { STAGE_LABEL, STAGES, type Stage } from '@/lib/stage';
import { announceInbox } from './KindContext';
import { EmailBody, Pictures } from './EmailBody';
import { KeyButton, useKeys } from './Mailbox';
import { ContactCard } from './MailList';
import { TeamChat } from './TeamChat';
import { Button, Loading, Notice, ago, inputCls, linkCls, plural } from './ui';

interface Email {
  id: string;
  mine: boolean;
  from: string;
  at: string;
  text: string;
  html: string | null;
  forwarded: boolean;
  pictures: { src: string; name: string }[];
  attachments: string[];
  automatic: boolean;
}
interface Data {
  contact: { id: string; kind: Kind; email: string; name: string; org: string; title: string; notes: string; status: string; stage: Stage; followUps: number; answered: boolean; threadId: string | null };
  poc: string | null;
  mine: boolean;
  canEdit: boolean;
  emails: Email[];
  problem: string | null;
  lastId: string | null;
  followUp: { due: string; text: string } | null;
  followedUpEnough: boolean;
  prompt: string | null;
}
interface Work {
  replies: { rows: { id: string }[] };
  followUps: { rows: { id: string }[] };
}
const day = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const card = 'rounded-[8px] bg-white px-5 py-4 ring-1 ring-black/5';
const quiet = 'text-muted hover:text-ink hover:underline disabled:opacity-45';

/** One contact: the emails in the middle, what to do next under them, and the team's chat beside them. */
export function Conversation({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [shown, setShown] = useState<string[]>([]);
  const outgoing = useOutbox().sending[id];
  const [busy, setBusy] = useState<'' | 'draft' | 'other'>('');
  const [near, setNear] = useState<{ next?: string; prev?: string }>({});
  const [tab, setTab] = useState<'emails' | 'chat'>('emails');

  const router = useRouter();
  const box = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(`/api/contacts/${id}/thread`);
      setData(d);
      setText(d.mine ? draftOf(id) || (d.followUp?.text ?? '') : '');
      announceInbox();
      // What J and K move to, in the same order as Home. Nice to have, so a failure stays quiet.
      api<Work>(`/api/organizer/stats?kind=${d.contact.kind}`).then((w) => {
        const ids = [...w.replies.rows, ...w.followUps.rows].map((r) => r.id);
        const at = ids.indexOf(id);
        // Once this one is dealt with it's off the list, so next is whatever is on top.
        setNear({ next: ids[at + 1], prev: ids[at - 1] });
      }, () => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => {
    void load();
    const sent = (e: Event) => (e as CustomEvent<string>).detail === id && void load();
    window.addEventListener(SENT_EVENT, sent);
    return () => window.removeEventListener(SENT_EVENT, sent);
  }, [load, id]);
  // Open on the newest email, like any inbox.
  const count = (data?.emails.length ?? 0) + (outgoing ? 1 : 0);
  useEffect(() => {
    if (count) thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [count]);

  const open = (to?: string) => to && router.push(`/c/${to}`);
  const canAnswer = !!data?.mine && data.contact.status === 'REPLIED';
  const canFollowUp = !!data?.mine && !!data.followUp && new Date(data.followUp.due) <= new Date();
  useKeys({
    escape: () => router.push('/'),
    j: near.next ? () => open(near.next) : undefined,
    k: near.prev ? () => open(near.prev) : undefined,
    r: (canAnswer || canFollowUp) && !outgoing ? () => box.current?.focus() : undefined,
    m: comment,
    e: canAnswer && !data?.contact.answered && !busy ? () => put('answered') : undefined,
    h: canFollowUp && !busy ? () => put('later') : undefined,
  });

  /** On a phone the chat is behind the emails, so bring it forward first. */
  function comment() {
    setTab('chat');
    requestAnimationFrame(() => document.getElementById('team-message')?.focus());
  }
  async function run(kind: 'draft' | 'other', work: () => Promise<string>) {
    setBusy(kind);
    try {
      const said = await work();
      if (kind !== 'draft') await load();
      if (said) say(said);
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    } finally {
      setBusy('');
    }
  }
  const send = () => data && sendSoon({ id, who: data.contact.name || data.contact.org || data.contact.email, type: canAnswer ? 'reply' : 'followup', text, lastId: data.lastId });
  const draft = () =>
    run('draft', async () => {
      if (text.trim() && !window.confirm('Replace what you have written with an AI draft?')) return '';
      const r = await api<{ text: string }>(`/api/contacts/${id}/draft`, { method: 'POST', body: {} });
      setText(r.text);
      saveDraft(id, r.text);
      return 'Here is a draft. Read it through before you send it.';
    });
  const copy = () =>
    run('draft', async () => {
      await navigator.clipboard.writeText(data?.prompt ?? '');
      return 'Copied. Paste it into ChatGPT or any other AI, then bring the answer back here.';
    });
  const setStage = (stage: Stage) =>
    run('other', async () => {
      await api('/api/contacts', { method: 'PATCH', body: { ids: [id], stage } });
      return `Marked ${STAGE_LABEL[stage].toLowerCase()}.`;
    });
  const put = (action: 'answered' | 'later') =>
    run('other', async () => {
      await api(`/api/contacts/${id}`, { body: { action } });
      return action === 'later' ? "Put off for 5 days. It'll be back in your inbox then." : data?.contact.stage === 'REACHED_OUT' ? 'Got it. Say how it went and it leaves your list.' : 'Taken off your list.';
    });

  if (!data) return error ? <div className="p-6"><Notice tone="red">{error}</Notice></div> : <Loading what="conversation" />;
  const c = data.contact;
  const title = c.org || c.name || c.email;
  const answering = canAnswer;
  const followingUp = canFollowUp;

  const writer = data.mine ? 'You' : data.poc;
  return (
    <div className="flex min-h-0 flex-1">
      <section aria-label="Emails" className={`min-h-0 min-w-0 flex-1 flex-col ${tab === 'emails' ? 'flex' : 'hidden'} lg:flex`}>
        <div ref={thread} className="min-h-0 flex-1 overflow-y-auto bg-[#f7f7f8] px-4 md:px-8">
          <div className="page-in mx-auto max-w-[46rem] pb-10 pt-6 md:pt-8">
            <div className="space-y-3">
              <header className="!mb-5 px-1">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <h1 className="min-w-0 break-words text-2xl font-bold leading-tight">{title}</h1>
                  {data.canEdit ? (
                    <select className={`${inputCls} !w-auto`} aria-label="Status" disabled={!!busy} value={c.stage} onChange={(e) => setStage(e.target.value as Stage)}>
                      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                    </select>
                  ) : (
                    <span className="text-sm text-muted">{STAGE_LABEL[c.stage]}</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-muted lg:hidden">{[c.name !== title && c.name, c.title, c.email !== title && c.email, data.poc && `POC ${data.poc}`].filter(Boolean).join(', ')}</p>
                {c.notes && <p className="mt-2 text-sm lg:hidden"><span className="text-muted">Notes: </span>{c.notes}</p>}
              </header>
              {data.problem && <Notice tone="red">{data.problem}</Notice>}
              {data.emails.map((e, i) => {
                const from = e.mine ? writer : e.from.replace(/\s*<.*>$/, '').replace(/^"|"$/g, '');
                // Long threads fold to one line per older email, like any inbox.
                if (i < data.emails.length - 2 && !shown.includes(e.id))
                  return (
                    <button key={e.id} type="button" onClick={() => setShown([...shown, e.id])} className={`flex w-full items-baseline gap-4 rounded-[8px] bg-white/60 px-5 py-2.5 text-left text-sm ring-1 ring-black/5 hover:bg-white ${i < data.emails.length - 3 && !shown.includes(data.emails[i + 1].id) ? '!mb-1' : ''}`}>
                      <b className="w-36 shrink-0 truncate font-bold">{from}</b>
                      <span className="min-w-0 flex-1 truncate text-muted">{e.text.replace(/\s+/g, ' ').slice(0, 200)}</span>
                      <span className="shrink-0 text-xs text-muted">{ago(e.at)}</span>
                    </button>
                  );
                return (
                  <article key={e.id} className={card}>
                    <p className="mb-1.5 flex items-baseline justify-between gap-4">
                      <b className="text-sm font-bold">{from}</b>
                      <span className="shrink-0 text-xs text-muted">{ago(e.at)}{e.automatic && ', automatic reply'}</span>
                    </p>
                    <EmailBody html={e.html} text={e.text} forwarded={e.forwarded} from={from ?? 'the POC'} />
                    <Pictures items={e.pictures} />
                    {e.attachments.length > 0 && <p className="mt-2 text-sm text-muted">Attached: {e.attachments.join(', ')}. Open it in Gmail.</p>}
                  </article>
                );
              })}
              {!data.emails.length && !data.problem && (
                <p>{c.status === 'QUEUED' || c.status === 'SENDING' ? 'The first email is on its way out.' : c.status === 'IN_REVIEW' ? 'The first email is waiting for a lead to approve it.' : 'SPARK has not emailed them yet.'} You can already talk about them in the team chat.</p>
              )}

              {outgoing ? (
                <article className={card}>
                  <p className="mb-1.5 flex items-baseline justify-between gap-4">
                    <b className="text-sm font-bold">You</b>
                    <span className="shrink-0 text-sm text-muted">sending…</span>
                  </p>
                  <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-muted">{outgoing.text}</div>
                </article>
              ) : (answering || followingUp) && data.lastId ? (
                <div className="rounded-[8px] bg-white shadow-[0_6px_24px_-10px_rgb(0_0_0/0.25)] ring-1 ring-black/10 focus-within:ring-black/30">
                  <p className="px-5 pt-4 text-sm text-muted">{answering ? `Reply to ${c.name || c.email}` : `No answer yet. Send ${c.followUps ? 'a second' : 'a'} follow-up?`}</p>
                  <textarea
                    ref={box}
                    className="block max-h-[50dvh] min-h-28 w-full resize-none bg-transparent px-5 py-3 text-[15px] leading-relaxed outline-none [field-sizing:content] placeholder:text-[#767676]"
                    aria-label={answering ? 'Your reply' : 'Your follow-up'}
                    placeholder="Write your reply"
                    maxLength={10_000}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      // An untouched follow-up is the lead's text, not a draft of yours.
                      saveDraft(id, e.target.value === data.followUp?.text ? '' : e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') e.currentTarget.blur();
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat && !busy && text.trim()) send();
                    }}
                  />
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-4 text-sm">
                    <Button disabled={!!busy || !text.trim()} onClick={send} title="⌘ or Ctrl + Enter">{answering ? 'Send reply' : 'Send follow-up'}</Button>
                    {answering && <button type="button" className={quiet} disabled={!!busy} onClick={draft}>{busy === 'draft' ? 'Writing…' : 'Draft with AI'}</button>}
                    {answering && data.prompt && <button type="button" className={quiet} disabled={!!busy} onClick={copy}>Copy for ChatGPT</button>}
                    {followingUp && <button type="button" className={quiet} disabled={!!busy} onClick={() => setStage('GHOSTED')}>Give up on them</button>}
                  </div>
                </div>
              ) : (
                <p className="px-1 pt-2 text-sm text-muted">                {c.status === 'OPTED_OUT'
                  ? 'They asked not to be emailed again.'
                  : c.status === 'BOUNCED'
                    ? 'The email bounced, so it never arrived.'
                    : data.followUp && new Date(data.followUp.due) > new Date()
                      ? `No answer yet. A follow-up is due ${day(data.followUp.due)}.`
                      : data.followedUpEnough && c.stage === 'REACHED_OUT'
                        ? `Followed up ${plural(c.followUps, 'time')} with no answer. Try someone else there, or mark them Ghosted.`
                        : !data.mine && data.poc
                          ? `Only ${data.poc} can write to them, because emails go out from the POC's inbox.`
                          : data.poc
                            ? 'Nothing to send right now.'
                            : 'Nobody is POC for this contact yet.'}
              </p>
              )}
              {answering && c.stage === 'REACHED_OUT' && (
                <p className="flex flex-wrap items-center gap-2 px-1 pt-2 text-sm">
                  <span className="mr-1 font-bold">How did it go?</span>
                  {(['INTERESTED', 'CONFIRMED', 'REJECTED'] as const).map((s) => <Button key={s} variant="secondary" className="!h-8" disabled={!!busy} onClick={() => setStage(s)}>{STAGE_LABEL[s]}</Button>)}
                </p>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-2 bg-[#f7f7f8] px-4 py-2.5 text-xs text-muted md:px-8">
          <KeyButton k="Esc" onClick={() => router.push('/')}>Inbox</KeyButton>
          {(answering || followingUp) && data.lastId && <span className="hidden md:block"><KeyButton k="R" onClick={() => box.current?.focus()}>{answering ? 'Reply' : 'Edit'}</KeyButton></span>}
          {answering && !c.answered && <KeyButton k="E" disabled={!!busy} onClick={() => put('answered')}>No reply needed</KeyButton>}
          {followingUp && <KeyButton k="H" disabled={!!busy} onClick={() => put('later')}>Not now</KeyButton>}
          <KeyButton k="M" onClick={comment}>Team chat</KeyButton>
          <span className="ml-auto flex gap-5">
            {data.mine && c.threadId && <a className={`${linkCls} hidden sm:block`} target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/#all/${c.threadId}`}>Open in Gmail</a>}
            {near.prev && <span className="hidden md:block"><KeyButton k="K" onClick={() => open(near.prev)}>Previous</KeyButton></span>}
            <KeyButton k="J" disabled={!near.next} onClick={() => open(near.next)}>Next</KeyButton>
          </span>
        </div>
      </section>
      <aside className={`min-h-0 w-full flex-col bg-white lg:flex lg:w-[300px] lg:shrink-0 ${tab === 'chat' ? 'flex' : 'hidden'}`}>
        <button type="button" onClick={() => setTab('emails')} className={`${linkCls} mx-5 mt-4 self-start text-sm lg:hidden`}>Back to the emails</button>
        <div className="hidden max-h-[40%] shrink-0 overflow-y-auto border-b border-line px-5 pb-5 pt-6 lg:block">
          <ContactCard org={c.org} name={c.name} email={c.email} title={c.title} stage={c.stage} notes={c.notes} poc={data.poc} />
        </div>
        <TeamChat contactId={id} />
      </aside>
    </div>
  );
}
