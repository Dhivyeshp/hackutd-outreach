'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { draftOf, saveDraft, say, SENT_EVENT, sendSoon, useOutbox } from '@/lib/outbox';
import { changeOf, moves, type Action, type MailState } from '@/lib/mail-actions';
import type { Kind } from '@/lib/kind';
import { openLabels, type Labelling } from '@/lib/my-labels';
import { openSnooze } from '@/lib/snoozed';
import { STAGE_LABEL, STAGES, type Stage } from '@/lib/stage';
import { announceInbox, useKind } from './KindContext';
import { openTags, useTags, type Tagging } from '@/lib/tags';
import { andOthers } from '@/lib/copies';
import { sendAt, useLater } from '@/lib/later';
import { AttachButton, AttachedFiles, useDraftFiles } from './Attach';
import { CopyLine, useCopies } from './CopyLine';
import { Format } from './Format';
import { LetterBox } from './LetterBox';
import { EmailThread, forward, type ThreadEmail } from './EmailThread';
import { KeyButton, useKeys } from './Mailbox';
import { ContactCard } from './MailList';
import { PrintButton } from './PrintButton';
import { LabelBar } from './GmailLabels';
import { MailTools, useMayTidy, useTidy } from './MailTools';
import { LaterCard } from './Scheduled';
import { SendButton } from './SendButton';
import { SignatureLine, useSigning } from './Signature';
import { SnoozedNote } from './Snooze';
import { TeamChat } from './TeamChat';
import { TagBar } from './Tags';
import { ThreadBar } from './ThreadBar';
import { VendorPanel, type Vendor } from './VendorPanel';
import { Button, Loading, Notice, inputCls, linkCls, plural } from './ui';

interface Data {
  contact: { id: string; kind: Kind; email: string; name: string; org: string; title: string; notes: string; status: string; stage: Stage; followUps: number; answered: boolean; threadId: string | null };
  poc: string | null;
  mine: boolean;
  canEdit: boolean;
  emails: ThreadEmail[];
  problem: string | null;
  lastId: string | null;
  /** Where it is in your Gmail, when you are the POC. */
  mail: MailState | null;
  /** Your Gmail labels on it, by id. */
  labels: string[];
  /** Everyone else on the email a reply would answer. */
  others: string[];
  followUp: { due: string; texts: string[] } | null;
  followedUpEnough: boolean;
  prompt: string | null;
  /** For Logistics: what is kept about a vendor. */
  vendor: Vendor | null;
}
interface Work {
  replies: { rows: { id: string }[] };
  followUps: { rows: { id: string }[] };
}
const day = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The follow-up to start from: the second time around, the second template. */
const firstText = (d: Data) => d.followUp?.texts[Math.min(d.contact.followUps, d.followUp.texts.length - 1)] ?? '';

const quiet = 'text-muted hover:text-ink hover:underline disabled:opacity-45';

/** One contact: the emails in the middle, what to do next under them, and the team's chat beside them. */
export function Conversation({ id }: { id: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const outgoing = useOutbox().sending[id];
  const [busy, setBusy] = useState<'' | 'draft' | 'other'>('');
  const [near, setNear] = useState<{ next?: string; prev?: string }>({});
  const [tab, setTab] = useState<'emails' | 'chat'>('emails');

  const copying = useCopies(id, data?.others ?? []);
  const { reload } = copying;
  const attaching = useDraftFiles(id);
  const { reload: reloadFiles } = attaching;
  const signing = useSigning();

  const router = useRouter();
  const tidy = useTidy();
  const may = useMayTidy();
  const { canTidy } = useKind().user;
  /** The newest email when this was last marked as read. */
  const seen = useRef<string | null>(undefined);
  const box = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<Data>(`/api/contacts/${id}/thread`);
      setData(d);
      setText(d.mine ? draftOf(id) || firstText(d) : '');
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
    const sent = (e: Event) => {
      const what = (e as CustomEvent<string>).detail;
      // A new email may have been the first one to this vendor.
      if (what.startsWith('new.')) return void load();
      if (what !== id) return;
      // One that was taken back is a draft again.
      if (draftOf(id)) setText(draftOf(id));
      reload();
      reloadFiles();
      void load();
    };
    window.addEventListener(SENT_EVENT, sent);
    return () => window.removeEventListener(SENT_EVENT, sent);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only reads this contact's draft
  }, [load, id]);
  // Open on the newest email, like any inbox.
  const count = (data?.emails.length ?? 0) + (outgoing ? 1 : 0);
  useEffect(() => {
    if (count) thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [count]);

  // Back to wherever they came from: the inbox, a search, or what needs them.
  const back = () => (window.history.length > 1 ? router.back() : router.push('/todo'));
  // Replace, so Back still leads to the list and not through everyone in between.
  const open = (to?: string) => to && router.replace(`/c/${to}`);
  const mail = data?.mail && data.contact.threadId ? { id: data.contact.threadId, ...data.mail } : null;
  const show = (to: MailState) => setData((d) => d && { ...d, mail: to });
  const act = (action: Action) => {
    if (!mail) return;
    void tidy(action, [mail]).then((done) => done || show(mail));
    show({ ...mail, ...changeOf(action) });
    if (canTidy && (moves(action) || action === 'unread')) back();
  };
  const labelling: Labelling | null = data && mail && { items: [{ id: mail.id, labels: data.labels }], title: data.contact.org || data.contact.name || data.contact.email, show: (_, how) => setData((d) => d && { ...d, labels: how(d.labels) }) };
  const label = () => { if (labelling && may()) openLabels(labelling); };
  const newest = data?.emails.at(-1)?.id;
  const unread = !!mail?.unread;
  useEffect(() => {
    if (mail && unread && seen.current !== newest) void tidy('read', [mail], true).then((done) => done && show({ ...mail, unread: false }));
    seen.current = newest;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each email that comes in
  }, [newest, unread]);
  const canAnswer = !!data?.mine && data.contact.status === 'REPLIED';
  const canFollowUp = !!data?.mine && !!data.followUp && new Date(data.followUp.due) <= new Date();
  const canTag = !!useTags();
  const tagging: Tagging | null = data && { to: { contactId: id }, title: data.contact.org || data.contact.name || data.contact.email };
  useKeys({
    s: mail ? () => act(mail.starred ? 'unstar' : 'star') : undefined,
    '#': mail && mail.place !== 'trash' ? () => act('trash') : undefined,
    l: tagging && canTag ? () => openTags(tagging) : undefined,
    v: labelling ? label : undefined,
    escape: back,
    j: near.next ? () => open(near.next) : undefined,
    k: near.prev ? () => open(near.prev) : undefined,
    r: (canAnswer || canFollowUp) && !outgoing ? () => box.current?.focus() : undefined,
    a: canAnswer && !outgoing ? () => { copying.everyone(); box.current?.focus(); } : undefined,
    m: comment,
    f: data?.mine && data.emails.length ? () => forward(data.emails.at(-1)!) : undefined,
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
  const canSend = !busy && !!text.trim() && !(canAnswer && copying.unfinished) && !attaching.uploading;
  const whoTo = data ? data.contact.name || data.contact.org || data.contact.email : '';
  const later = useLater().list?.find((l) => l.draft === id);
  const send = (at?: string) => {
    if (!data || !canSend || later) return;
    const mail = { own: { type: canAnswer ? ('reply' as const) : ('followup' as const), contact: id }, subject: `${canAnswer ? 'Reply' : 'Follow-up'} to ${data.contact.org || whoTo}`, id, who: canAnswer ? andOthers(whoTo, copying.copies) : whoTo, text, url: `/api/contacts/${id}/send`, page: `/c/${id}`, body: { type: canAnswer ? 'reply' : 'followup', text, sign: canAnswer && signing.on, lastId: data.lastId, files: attaching.files.map((f) => f.id), ...(canAnswer ? copying.copies : {}) } };
    if (at) void sendAt(mail, at);
    else sendSoon(mail);
  };
  const draft = () =>
    run('draft', async () => {
      if (text.trim() && !window.confirm('Replace what you have written with an AI draft?')) return '';
      const r = await api<{ text: string }>(`/api/contacts/${id}/draft`, { method: 'POST', body: {} });
      setText(r.text);
      saveDraft(id, r.text);
      return 'Here is a draft. Read it through before you send it.';
    });
  function start(from: string) {
    if (text.trim() && !data?.followUp?.texts.includes(text) && !window.confirm('Replace what you have written?')) return;
    setText(from);
    saveDraft(id, data && from === firstText(data) ? '' : from);
    box.current?.focus();
  }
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

  if (!data) return error ? <div><ThreadBar back={back} /><div className="p-6"><Notice tone="red">{error}</Notice></div></div> : <Loading what="conversation" />;
  const c = data.contact;
  const title = c.org || c.name || c.email;
  const answering = canAnswer;
  const followingUp = canFollowUp;

  const writer = data.mine ? 'You' : data.poc;
  return (
    <div className="flex min-h-0 flex-1">
      <section aria-label="Emails" className={`min-h-0 min-w-0 flex-1 flex-col ${tab === 'emails' ? 'flex' : 'hidden'} md:flex`}>
        <ThreadBar back={back} prev={near.prev ? () => open(near.prev) : null} next={near.next ? () => open(near.next) : null} tools={mail && <MailTools state={mail} except={['read', 'spam']} noKeys={['archive', 'snooze']} run={act} snooze={() => { if (may()) openSnooze({ items: [mail], title, picked: back }); }} label={label} />}>
          <PrintButton title={data.emails[0]?.subject || title} emails={data.emails} />
          {data.mine && c.threadId && <a className={linkCls} target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/#all/${c.threadId}`}>Open in Gmail</a>}
        </ThreadBar>
        <div ref={thread} className="min-h-0 flex-1 overflow-y-auto px-4 md:px-8">
          <div className="page-in mx-auto max-w-[60rem] pb-10 pt-6 md:pt-8">
            <div>
              <header className="mb-2 px-1">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <h1 className="min-w-0 break-words font-sans text-[22px] font-normal leading-tight tracking-normal">{title}</h1>
                  {data.canEdit ? (
                    <select className={`${inputCls} !w-auto`} aria-label="Status" disabled={!!busy} value={c.stage} onChange={(e) => setStage(e.target.value as Stage)}>
                      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                    </select>
                  ) : (
                    <span className="text-sm text-muted">{STAGE_LABEL[c.stage]}</span>
                  )}
                </div>
                <p className="mt-1 text-sm text-muted md:hidden">{[c.name !== title && c.name, c.title, c.email !== title && c.email, data.poc && `POC ${data.poc}`].filter(Boolean).join(', ')}</p>
                {c.notes && <p className="mt-2 text-sm md:hidden"><span className="text-muted">Notes: </span>{c.notes}</p>}
                {tagging && <div className="mt-3 flex flex-wrap items-center gap-2">{labelling && <LabelBar what={labelling} />}<TagBar what={tagging} onOpen={() => openTags(tagging)} /></div>}
              </header>
              {data.vendor && <VendorPanel id={id} email={c.email} status={c.status} canEdit={data.canEdit} vendor={data.vendor} reload={load} />}
              {mail && <SnoozedNote state={mail} unsnooze={() => act('inbox')} />}
              {data.problem && <Notice tone="red">{data.problem}</Notice>}
              <EmailThread emails={data.emails} mine={writer ?? 'the POC'} outgoing={outgoing?.text} canForward={data.mine} />
              {!data.emails.length && !data.problem && (
                <p>{c.status === 'QUEUED' || c.status === 'SENDING' ? 'The first email is on its way out.' : c.status === 'IN_REVIEW' ? data.vendor ? "A lead has to say yes before the first email. It's on their Approvals page." : 'The first email is waiting for approval, or for its POC to pick a send time.' : data.vendor && c.stage !== 'NEW' ? 'No emails with them in SPARK. Calls and forms are in the team chat.' : 'SPARK has not emailed them yet.'} You can already talk about them in the team chat.</p>
              )}

              {outgoing ? null : later ? <LaterCard l={later} inThread /> : (answering || followingUp) && data.lastId ? (
                <div {...attaching.drop} className={`mt-3 rounded-xl shadow-[0_1px_3px_rgb(0_0_0/0.14),0_4px_12px_-4px_rgb(0_0_0/0.12)] ring-1 ring-black/5 focus-within:ring-black/25 ${attaching.over ? 'bg-blush' : 'bg-white'}`}>
                  {answering ? <CopyLine to={c.name || c.email} state={copying} /> : (
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4 text-sm">
                      <p className="text-muted">No answer yet. Send {c.followUps ? 'a second' : 'a'} follow-up?</p>
                      <div role="group" aria-label="Start from" className="flex flex-wrap gap-1">
                        {[...(data.followUp?.texts ?? []), ''].map((t, i, all) => (
                          <button key={i} type="button" aria-pressed={text === t} onClick={() => start(t)} className="rounded-full px-3 py-1 text-muted hover:bg-wash hover:text-ink aria-pressed:bg-wash aria-pressed:font-semibold aria-pressed:text-ink">
                            {i === all.length - 1 ? 'Write my own' : all.length > 2 ? `Template ${i + 1}` : 'Template'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <LetterBox
                    box={box}
                    label={answering ? 'Your reply' : 'Your follow-up'}
                    placeholder={answering ? 'Write your reply' : 'Write your follow-up'}
                    className="block max-h-[50dvh] overflow-y-auto min-h-28 w-full bg-transparent px-5 py-3 text-[15px] leading-relaxed !outline-none"
                    value={text}
                    onChange={(now) => { setText(now); /* An untouched follow-up is the team's text, not a draft of yours. */ saveDraft(id, now === firstText(data) ? '' : now); }}
                    onPaste={attaching.paste}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) send(); }}
                  />
                  {answering && <SignatureLine state={signing} className="px-5 pb-3" />}
                  <AttachedFiles state={attaching} className="px-5 pb-3" />
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-4 text-sm">
                    <SendButton disabled={!canSend} onSend={() => send()} onLater={send}>{answering ? 'Send reply' : 'Send follow-up'}</SendButton>
                    {answering && <button type="button" className="glow px-4 py-1.5 font-medium" aria-busy={busy === 'draft'} disabled={!!busy} onClick={draft}>{busy === 'draft' ? 'Writing…' : 'Draft with AI'}</button>}
                    <Format box={box} /><AttachButton state={attaching} />
                    {answering && data.prompt && <button type="button" className={quiet} disabled={!!busy} onClick={copy}>Copy for ChatGPT</button>}
                    {followingUp && <button type="button" className={quiet} disabled={!!busy} onClick={() => setStage('GHOSTED')}>Give up on them</button>}
                  </div>
                </div>
              ) : (
                <p className="px-1 pt-2 text-sm text-muted">                {mail?.place === 'trash'
                  ? 'This conversation is in your Trash. Move it to your inbox to write to them.'
                  : c.status === 'OPTED_OUT'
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
                            ? (data.vendor?.first ? 'Your first email starts above.' : 'Nothing to send right now.')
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
          {(answering || followingUp) && data.lastId && !later && <span className="hidden md:block"><KeyButton k="R" onClick={() => box.current?.focus()}>{answering ? 'Reply' : 'Edit'}</KeyButton></span>}
          {answering && !c.answered && <KeyButton k="E" disabled={!!busy} onClick={() => put('answered')}>No reply needed</KeyButton>}
          {followingUp && <KeyButton k="H" disabled={!!busy} onClick={() => put('later')}>Not now</KeyButton>}
          <KeyButton k="M" onClick={comment}>Team chat</KeyButton>
        </div>
      </section>
      <aside className={`min-h-0 w-full flex-col border-l border-line bg-white md:flex md:w-[300px] md:shrink-0 ${tab === 'chat' ? 'flex' : 'hidden'}`}>
        <button type="button" onClick={() => setTab('emails')} className={`${linkCls} mx-5 mt-4 self-start text-sm md:hidden`}>Back to the emails</button>
        <div className="hidden max-h-[40%] shrink-0 overflow-y-auto border-b border-line px-5 pb-5 pt-6 md:block">
          <ContactCard org={c.org} name={c.name} email={c.email} title={c.title} stage={c.stage} notes={c.notes} poc={data.poc} />
        </div>
        <TeamChat url={`/api/contacts/${id}/chat`} empty="Nobody has said anything yet. Type @ to bring someone in: they can then open this contact and answer here." />
      </aside>
    </div>
  );
}
