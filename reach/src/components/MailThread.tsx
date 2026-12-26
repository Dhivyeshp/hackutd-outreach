'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { nextTo } from '@/lib/mailbox';
import { draftOf, saveDraft, SENT_EVENT, sendSoon, useOutbox } from '@/lib/outbox';
import { EmailThread, type ThreadEmail } from './EmailThread';
import { Glyph } from './Glyph';
import { useKeys } from './Mailbox';
import { Button, linkCls, Loading, Notice, plural } from './ui';

interface Data {
  subject: string;
  emails: ThreadEmail[];
  lastId: string | null;
  answer: { to: string; others: string[] } | null;
  contact: string | null;
}
const round = 'grid size-9 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06] disabled:opacity-30 disabled:hover:bg-transparent';

/** One conversation from your own Gmail, with a reply box under it. */
export function MailThread({ id }: { id: string }) {
  const key = `mail.${id}`;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState(() => draftOf(key));
  const outgoing = useOutbox().sending[key];
  const router = useRouter();
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(`/api/mail/${id}`);
      setData(d);
      setText(draftOf(key));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, key]);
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
  // Back to the same folder or search, not always the inbox.
  const back = () => (nextTo(id, 0) ? router.back() : router.push('/'));
  const answer = data?.answer;
  const send = () => data && answer && sendSoon({ id: key, who: answer.to, url: `/api/mail/${id}`, page: `/mail/${id}`, body: { text, lastId: data.lastId }, text });
  useKeys({ escape: back, u: back, j: () => open(1), k: () => open(-1), r: answer && !outgoing ? () => box.current?.focus() : undefined });

  if (!data) return error ? <div className="p-6"><Notice tone="red">{error}</Notice></div> : <Loading what="email" />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line px-3 text-sm">
        <button type="button" aria-label="Back" title="Back (Esc)" className={round} onClick={back}><Glyph name="back" /></button>
        <a className={`${linkCls} ml-auto mr-3`} target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/#all/${id}`}>Open in Gmail</a>
        <button type="button" aria-label="Previous email" title="Previous (K)" className={round} disabled={!nextTo(id, -1)} onClick={() => open(-1)}><Glyph name="left" /></button>
        <button type="button" aria-label="Next email" title="Next (J)" className={round} disabled={!nextTo(id, 1)} onClick={() => open(1)}><Glyph name="right" /></button>
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-8">
        <div className="page-in max-w-[60rem]">
          <div>
            <h1 className="break-words pb-3 pt-5 font-sans text-[22px] font-normal leading-tight tracking-normal">{data.subject}</h1>
            <EmailThread emails={data.emails} mine="You" outgoing={outgoing?.text} />
            {data.contact ? (
              <p className="py-4 pl-[3.25rem] text-sm">This is one of your SPARK contacts. <Link className={linkCls} href={`/c/${data.contact}`}>Reply on their page</Link></p>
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
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat && text.trim()) send();
                  }}
                />
                <div className="px-5 pb-4"><Button className="!rounded-full !px-6" disabled={!text.trim()} onClick={send} title="⌘ or Ctrl + Enter">Send</Button></div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
