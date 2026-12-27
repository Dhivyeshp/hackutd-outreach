'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { sendAt, useLater } from '@/lib/later';
import { changeOf, moves, type Action, type MailState } from '@/lib/mail-actions';
import { nextTo } from '@/lib/mailbox';
import { openLabels, type Labelling } from '@/lib/my-labels';
import { draftOf, say, saveDraft, SENT_EVENT, sendSoon, useOutbox } from '@/lib/outbox';
import { openSnooze } from '@/lib/snoozed';
import { openTags, useTags, type Tagging } from '@/lib/tags';
import { adopt, throwAway, useAutosave } from '@/lib/autosave';
import { andOthers } from '@/lib/copies';
import type { Opened } from '@/lib/gmail-drafts';
import { continueDraft, discardFrom, draftsIn, sayLost } from '@/lib/open-draft';
import { AttachButton, AttachedFiles, useDraftFiles } from './Attach';
import { CopyLine, useCopies } from './CopyLine';
import { Format, formatKey } from './Format';
import { DraftCard, DraftChoice, DraftNote } from './DraftNote';
import { EmailThread, forward, type ThreadEmail } from './EmailThread';
import { useKeys } from './Mailbox';
import { PrintButton } from './PrintButton';
import { MailTools, snoozable, toolsFor, useMayTidy, useTidy } from './MailTools';
import { LabelBar } from './GmailLabels';
import { useKind } from './KindContext';
import { TagBar } from './Tags';
import { TeamChat } from './TeamChat';
import { ThreadBar } from './ThreadBar';
import { LaterCard } from './Scheduled';
import { SendButton } from './SendButton';
import { SignatureLine, useSigning } from './Signature';
import { SnoozedNote } from './Snooze';
import { linkCls, Loading, Notice } from './ui';

interface Data {
  subject: string;
  emails: ThreadEmail[];
  lastId: string | null;
  answer: { to: string; others: string[] } | null;
  contact: string | null;
  prompt: string | null;
  /** Where it is in your Gmail. Not there for a teammate's. */
  state: MailState | null;
  /** Your Gmail labels on it, by id. */
  labels: string[];
  /** There is an unsent draft in it. */
  drafted: boolean;
  /** Whose inbox it is in, when it isn't yours. */
  owner?: string;
}
const quiet = 'text-muted hover:text-ink hover:underline disabled:opacity-45';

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
  const copying = useCopies(key, data?.answer?.others ?? []);
  const { reload } = copying;
  const tidy = useTidy();
  const may = useMayTidy();
  const attaching = useDraftFiles(key);
  const signing = useSigning();
  const { reload: reloadFiles } = attaching;
  const box = useRef<HTMLTextAreaElement>(null);
  /** The newest email when this was last marked as read. */
  const seen = useRef<string | null>(undefined);
  const { canTidy } = useKind().user;
  const saving = useAutosave(key, canTidy && !shared && !!data?.answer);
  /** Drafts in this conversation that the reply box can't take. */
  const [others, setOthers] = useState<Opened[]>([]);
  const scroller = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(base);
      // A contact's page has more: their status, notes and the chat about them.
      if (d.contact) return router.replace(`/c/${d.contact}`);
      // Without them the conversation still opens, and an unfinished reply in this tab is still there.
      const drafts = canTidy && !shared && d.drafted ? await draftsIn(id).catch(() => []) : [];
      const mine = drafts.find((x) => x.key === key);
      if (mine) {
        if (!draftOf(key)) sayLost(mine);
        adopt(key, mine);
      }
      setOthers(drafts.filter((x) => x !== mine));
      setData(d);
      setText(draftOf(key));
      reload();
      reloadFiles();
    } catch (e) {
      setError((e as Error).message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only reads this key's draft
  }, [base, key, router, canTidy, shared, id]);
  useEffect(() => {
    void load();
    const sent = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== key) return;
      if (draftOf(key)) setText(draftOf(key));
      void load();
    };
    window.addEventListener(SENT_EVENT, sent);
    return () => window.removeEventListener(SENT_EVENT, sent);
  }, [load, key]);

  const open = (by: number) => {
    const to = nextTo(id, by);
    if (to) router.replace(to.contact ? `/c/${to.contact}` : `/mail/${to.id}`);
  };
  // Back to the same folder, search or tag, not always the inbox.
  const back = () => (window.history.length > 1 ? router.back() : router.push('/'));
  const state = data?.state ?? null;
  const show = (to: MailState) => setData((d) => d && { ...d, state: to });
  const act = (action: Action) => {
    if (!state) return;
    void tidy(action, [{ id, ...state }]).then((done) => done || show(state));
    show({ ...state, ...changeOf(action) });
    // Like Gmail: once it is dealt with you are back at the list. Staying would mark it read again.
    if (canTidy && (moves(action) || action === 'unread')) back();
  };
  const labelling: Labelling | null = data && state && { items: [{ id, labels: data.labels }], title: data.subject, show: (_, how) => setData((d) => d && { ...d, labels: how(d.labels) }) };
  const label = labelling ? () => { if (may()) openLabels(labelling); } : undefined;
  const snooze = state && snoozable([{ id, ...state }]).length ? () => { if (may()) openSnooze({ items: [{ id, ...state }], title: data!.subject, picked: back }); } : undefined;
  const unread = !!state?.unread;
  useEffect(() => {
    if (unread && seen.current !== data?.lastId) void tidy('read', [{ id, ...data!.state! }], true).then((done) => done && show({ ...data!.state!, unread: false }));
    seen.current = data?.lastId;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each email that comes in
  }, [data?.lastId, unread]);
  const answer = data?.answer;
  const canSend = !writing && !!text.trim() && !copying.unfinished && !attaching.uploading;
  const later = useLater().list?.find((l) => l.draft === key);
  const send = (at?: string) => {
    if (!data || !answer || !canSend || later) return;
    const mail = { own: { type: 'mail' as const, thread: id }, subject: data.subject, id: key, who: andOthers(answer.to, copying.copies), url: `/api/mail/${id}`, page: `/mail/${id}`, body: { text, sign: signing.on, lastId: data.lastId, files: attaching.files.map((f) => f.id), ...copying.copies }, text };
    if (at) void sendAt(mail, at);
    else sendSoon(mail);
  };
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
  function discard() {
    if (!window.confirm('Throw this reply away?')) return;
    throwAway(key).catch((e: Error) => say(`The draft is still in your Gmail. ${e.message}`, { tone: 'red', href: '/?box=drafts' }));
    setText('');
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
  const keys = state ? Object.fromEntries(toolsFor([{ id, ...state }]).flatMap((t) => (t.k && t.k !== 'U' ? [[t.k.toLowerCase(), () => act(t.action)]] : []))) : {};
  useKeys({ ...keys, h: snooze, v: label, s: state ? () => act(state.starred ? 'unstar' : 'star') : undefined, l: tagging && canTag ? () => openTags(tagging) : undefined, escape: back, u: back, m: comment, f: data && !data.owner && data.emails.length ? () => forward(data.emails.at(-1)!) : undefined, j: () => open(1), k: () => open(-1), a: answer && !outgoing ? () => { copying.everyone(); box.current?.focus(); } : undefined, r: answer && !outgoing ? () => box.current?.focus() : undefined });

  if (!data) return error ? <div><ThreadBar back={back} /><div className="p-6"><Notice tone="red">{error}</Notice></div></div> : <Loading what="email" />;
  return (
    <div className="flex min-h-0 flex-1">
    <section aria-label="Emails" className={`min-h-0 min-w-0 flex-1 flex-col ${tab === 'emails' ? 'flex' : 'hidden'} md:flex`}>
      <ThreadBar back={back} prev={nextTo(id, -1) ? () => open(-1) : null} next={nextTo(id, 1) ? () => open(1) : null} tools={state && <MailTools state={{ id, ...state }} except={['read']} run={act} snooze={() => snooze?.()} label={() => label?.()} />}>
        <button type="button" className={`${linkCls} md:hidden`} onClick={comment}>Team chat</button>
        <PrintButton title={data.subject} emails={data.emails} />
        {!shared && <a className={linkCls} target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/#all/${id}`}>Open in Gmail</a>}
      </ThreadBar>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-8">
        <div className="page-in mx-auto max-w-[60rem]">
          <div>
            <h1 className="break-words pb-3 pt-5 font-sans text-[22px] font-normal leading-tight tracking-normal">{data.subject}</h1>
            {tagging && <div className="flex flex-wrap items-center gap-2 pb-2">{labelling && <LabelBar what={labelling} />}<TagBar what={tagging} onOpen={() => openTags(tagging)} /></div>}
            {state && <SnoozedNote state={{ id, ...state }} unsnooze={() => act('inbox')} />}
            <EmailThread emails={data.emails} mine={data.owner ?? 'You'} outgoing={outgoing?.text} canForward={!data.owner} />
            {data.owner ? (
              <p className="py-4 text-sm text-muted">This is in {data.owner}&apos;s inbox, so only they can reply. Tell them what you think in the team chat.</p>
            ) : later && !outgoing ? (
              <LaterCard l={later} inThread />
            ) : answer && !outgoing ? (
              <div {...attaching.drop} className={`mt-3 rounded-xl shadow-[0_1px_3px_rgb(0_0_0/0.14),0_4px_12px_-4px_rgb(0_0_0/0.12)] ring-1 ring-black/5 focus-within:ring-black/25 ${attaching.over ? 'bg-blush' : 'bg-white'}`}>
                <CopyLine to={answer.to} state={copying} />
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
                  onPaste={attaching.paste}
                  onKeyDown={(e) => {
                    if (formatKey(e)) return;
                    if (e.key === 'Escape') e.currentTarget.blur();
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) send();
                  }}
                />
                <SignatureLine state={signing} className="px-5 pb-3" />
                <AttachedFiles state={attaching} className="px-5 pb-3" />
                <DraftChoice id={key} state={saving} onTheirs={() => window.dispatchEvent(new CustomEvent(SENT_EVENT, { detail: key }))} className="px-5 pb-3" />
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-4 text-sm"><SendButton disabled={!canSend} onSend={() => send()} onLater={send}>Send</SendButton><button type="button" className="glow px-4 py-1.5 font-medium" aria-busy={writing} disabled={writing} onClick={draft}>{writing ? 'Writing…' : 'Draft with AI'}</button><Format box={box} /><AttachButton state={attaching} />{data.prompt && <button type="button" className={quiet} disabled={writing} onClick={copy}>Copy for ChatGPT</button>}{canTidy && (saving || text.trim() || attaching.files.length > 0) && <span className="ml-auto flex items-baseline gap-4"><DraftNote state={saving} /><button type="button" className={quiet} onClick={discard}>Discard</button></span>}</div>
              </div>
            ) : null}
            {others.map((d) => <DraftCard key={d.id} draft={d} alone={!data.answer} onContinue={d.key ? () => void continueDraft(d).catch((e: Error) => say(e.message, { tone: 'red' })) : undefined} onDiscard={() => void discardFrom(d).then((done) => done && (data.answer ? load() : back()))} />)}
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
