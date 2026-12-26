'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { nextTo } from '@/lib/mailbox';
import { draftOf, say, saveDraft, SENT_EVENT, sendSoon, useOutbox } from '@/lib/outbox';
import { openTags, useTags, type Tagging } from '@/lib/tags';
import { EmailThread, type ThreadEmail } from './EmailThread';
import { Glyph } from './Glyph';
import { useKeys } from './Mailbox';
import { TagBar } from './Tags';
import { TeamChat } from './TeamChat';
import { Button, linkCls, Loading, Notice, plural } from './ui';

interface Data {
  subject: string;
  emails: ThreadEmail[];
  lastId: string | null;
  answer: { to: string; others: string[] } | null;
  contact: string | null;
  prompt: string | null;
  /** Whose inbox it is in, when it isn't yours. */
  owner?: string;
}
const quiet = 'text-muted hover:text-ink hover:underline disabled:opacity-45';
const round = 'grid size-9 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06] disabled:opacity-30 disabled:hover:bg-transparent';

/** One conversation from your own Gmail, with a reply box under it. */
export function MailThread({ id, shared = false }: { id: string; shared?: boolean }) {
  const key = `mail.${id}`;
  const base = `/api/${shared ? 'shared' : 'mail'}/${id}`;
  const [tab, setTab] = useState<'emails' | 'chat'>('emails');
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState(() => draftOf(key));
  const [writing, setWriting] = useState(false);
  const outgoing = useOutbox().sending[key];
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(base);
      // A contact's page has more: their status, notes and the chat about them.
      if (d.contact) return router.replace(`/c/${d.contact}`);
      setData(d);
      setText(draftOf(key));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [base, key, router]);
  useEffect(() => {
    void load();
    const sent = (e: Event) => (e as CustomEvent<string>).detail === key && void load();
    window.addEventListener(SENT_EVENT, sent);
    return () => window.removeEventListener(SENT_EVENT, sent);
  }, [load, key]);

  const open = (by: number) => {
    const to = nextTo(id, by);
    if (to) router.replace(to.contact ? `/c/${to.contact}` : `/mail/${to.id}`);
  };
  // Back to the same folder, search or tag, not always the inbox.
  const back = () => (window.history.length > 1 ? router.back() : router.push('/'));
  const answer = data?.answer;
  const send = () => data && answer && sendSoon({ id: key, who: answer.to, url: `/api/mail/${id}`, page: `/mail/${id}`, body: { text, lastId: data.lastId }, text });
  async function draft() {
    if (text.trim() && !window.confirm('Replace what you have written with an AI draft?')) return;
    setWriting(true);
    try {
      const r = await api<{ text: string }>(`/api/mail/${id}/draft`, { method: 'POST', body: {} });
      setText(r.text);
      saveDraft(key, r.text);
      say('Here is a draft. Read it through before you send it.');
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    } finally {
      setWriting(false);
    }
  }
  const copy = () =>
    navigator.clipboard.writeText(data?.prompt ?? '').then(
      () => say('Copied. Paste it into ChatGPT or any other AI, then bring the answer back here.'),
      (e: Error) => say(e.message, { tone: 'red' }),
    );
  const canTag = !!useTags();
  // Tags are on your own copy, so a teammate's email has none.
  const tagging: Tagging | null = data && !shared ? { to: { threadId: id }, title: data.subject } : null;
  /** On a small screen the chat is behind the emails, so bring it forward first. */
  function comment() {
    setTab('chat');
    requestAnimationFrame(() => document.getElementById('team-message')?.focus());
  }
  useKeys({ l: tagging && canTag ? () => openTags(tagging) : undefined, escape: back, u: back, m: comment, j: () => open(1), k: () => open(-1), r: answer && !outgoing ? () => box.current?.focus() : undefined });

  if (!data) return error ? <div className="p-6"><Notice tone="red">{error}</Notice></div> : <Loading what="email" />;
  return (
    <div className="flex min-h-0 flex-1">
    <section aria-label="Emails" className={`min-h-0 min-w-0 flex-1 flex-col ${tab === 'emails' ? 'flex' : 'hidden'} md:flex`}>
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line px-3 text-sm">
        <button type="button" aria-label="Back" title="Back (Esc)" className={round} onClick={back}><Glyph name="back" /></button>
        <span className="ml-auto mr-3 flex gap-4">
          <button type="button" className={`${linkCls} md:hidden`} onClick={comment}>Team chat</button>
          {!shared && <a className={linkCls} target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/#all/${id}`}>Open in Gmail</a>}
        </span>
        <button type="button" aria-label="Previous email" title="Previous (K)" className={round} disabled={!nextTo(id, -1)} onClick={() => open(-1)}><Glyph name="left" /></button>
        <button type="button" aria-label="Next email" title="Next (J)" className={round} disabled={!nextTo(id, 1)} onClick={() => open(1)}><Glyph name="right" /></button>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-8">
        <div className="page-in max-w-[60rem]">
          <div>
            <h1 className="break-words pb-3 pt-5 font-sans text-[22px] font-normal leading-tight tracking-normal">{data.subject}</h1>
            {tagging && <div className="pb-2"><TagBar what={tagging} onOpen={() => openTags(tagging)} /></div>}
            <EmailThread emails={data.emails} mine={data.owner ?? 'You'} outgoing={outgoing?.text} />
            {data.owner ? (
              <p className="py-4 text-sm text-muted sm:pl-[3.25rem]">This is in {data.owner}&apos;s inbox, so only they can reply. Tell them what you think in the team chat.</p>
            ) : answer && !outgoing ? (
              <div className="ml-0 mt-3 rounded-xl bg-white shadow-[0_1px_3px_rgb(0_0_0/0.14),0_4px_12px_-4px_rgb(0_0_0/0.12)] ring-1 ring-black/5 focus-within:ring-black/25 sm:ml-[3.25rem]">
                <p className="px-5 pt-4 text-sm text-muted">Reply to {answer.to}{answer.others.length > 0 && <span title={answer.others.join(', ')}>. {plural(answer.others.length, 'other person', 'other people')} on this email won&apos;t get it. To reply to everyone, open it in Gmail.</span>}</p>
                <textarea
                  ref={box}
                  aria-label="Your reply"
                  placeholder="Write your reply"
                  maxLength={10_000}
                  className="block max-h-[50dvh] min-h-24 w-full resize-none bg-transparent px-5 py-3 text-[15px] leading-relaxed !outline-none [field-sizing:content] placeholder:text-[#767676]"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    saveDraft(key, e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') e.currentTarget.blur();
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat && !writing && text.trim()) send();
                  }}
                />
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-4 text-sm"><Button className="!rounded-full !px-6" disabled={writing || !text.trim()} onClick={send} title="⌘ or Ctrl + Enter">Send</Button><button type="button" className={quiet} disabled={writing} onClick={draft}>{writing ? 'Writing…' : 'Draft with AI'}</button>{data.prompt && <button type="button" className={quiet} disabled={writing} onClick={copy}>Copy for ChatGPT</button>}</div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </section>
      <aside aria-label="Team chat" className={`min-h-0 w-full shrink-0 flex-col border-l border-line bg-white md:flex md:w-[300px] ${tab === 'chat' ? 'flex' : 'hidden'}`}>
        <button type="button" className="shrink-0 border-b border-line px-5 py-3 text-left text-sm font-medium md:hidden" onClick={() => setTab('emails')}>Back to the emails</button>
        <TeamChat url={`${base}/chat`} note={shared ? `Only ${data.owner} and people tagged here see this.` : 'Only you and people you tag see this.'} empty={shared ? 'The messages here were deleted.' : 'Type @ to bring a teammate in. They can then read this whole email conversation and answer here.'} />
      </aside>
    </div>
  );
}
