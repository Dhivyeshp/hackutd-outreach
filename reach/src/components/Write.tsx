'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { andOthers, readAddresses } from '@/lib/copies';
import { sendAt } from '@/lib/later';
import { COMPOSE_EVENT, currentDraft, json, setCurrent, type Along } from '@/lib/draft';
import { draftOf, saveDraft, say, sendSoon } from '@/lib/outbox';
import type { Person } from '@/lib/suggest';
import { putAway, throwAway, useAutosave } from '@/lib/autosave';
import { AttachButton, AttachedFiles, useDraftFiles } from './Attach';
import { AddressRow, CopyButtons, CopyRows, useCopies } from './CopyLine';
import { DraftChoice, DraftNote } from './DraftNote';
import { Format, formatKey } from './Format';
import { Glyph } from './Glyph';
import { useKind } from './KindContext';
import { SendButton } from './SendButton';
import { SignatureLine, useSigning } from './Signature';
import { plural } from './ui';

interface Head {
  to: string[];
  subject: string;
}
const headOf = (key: string): Head => {
  const had = json<Partial<Omit<Head, 'to'>> & { to?: string | string[] }>(`${key}.head`, {});
  // Kept by an older version of this window as it was typed.
  return { subject: had.subject ?? '', to: typeof had.to === 'string' ? readAddresses(had.to).found : (had.to ?? []) };
};

/** An email in your own words, to anyone, from your own Gmail. */
export function Write({ reopen, onClose, closed }: { reopen: () => void; onClose: () => void; closed: RefObject<boolean> }) {
  const [id] = useState(currentDraft);
  const key = `new.${id}`;
  const [head, setHead] = useState(() => headOf(key));
  const [text, setText] = useState(() => draftOf(key));
  const copying = useCopies(key, []);
  const attaching = useDraftFiles(key);
  const signing = useSigning();
  // Once it is closed and all of it is in Gmail, it waits in Drafts and the next new email starts empty.
  const saving = useAutosave(key, useKind().user.canTidy, () => {
    if (!closed.current) return;
    if (putAway(key)) say('Saved in Drafts.');
    if (draftOf('new.id') === id) setCurrent('');
  });
  const [forward, setForward] = useState(() => json<Along | null>(`${key}.forward`, null));
  /** What is in the To field and isn't an address. */
  const [left, setLeft] = useState('');
  const [picked, setPicked] = useState<Person[]>([]);
  const to = useRef<HTMLInputElement>(null);
  const subject = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const change = (next: Partial<Head>) => {
    const now = { ...head, ...next };
    setHead(now);
    saveDraft(`${key}.head`, now.to.length || now.subject ? JSON.stringify(now) : '');
  };

  useEffect(() => (headOf(key).to.length ? body.current?.focus() : to.current?.focus()), [key]);
  const canSend = head.to.length > 0 && !left && !!(text.trim() || forward) && !copying.unfinished && !attaching.uploading;
  function send(at?: string) {
    if (!canSend || (!head.subject.trim() && !window.confirm('Send this without a subject?'))) return;
    const back = () => {
      setCurrent(id);
      reopen();
    };
    const mail = { own: { type: 'new' as const }, subject: head.subject, id: key, who: andOthers(head.to[0], { cc: [...head.to.slice(1), ...copying.copies.cc], bcc: copying.copies.bcc }), text, url: '/api/mail', body: { id, to: head.to, sign: signing.on, ...(forward ? { forward } : {}), subject: head.subject, text, files: attaching.files.map((f) => f.id), ...copying.copies }, back };
    // The next new email starts empty.
    const away = () => {
      setCurrent('');
      onClose();
    };
    // Stays open until the time is saved, so nothing is lost if it can't be.
    if (at) return void sendAt(mail, at).then((done) => done && away());
    sendSoon(mail);
    away();
  }
  function discard() {
    if ((text.trim() || attaching.files.length || forward) && !window.confirm('Throw this email away?')) return;
    throwAway(key).catch((e: Error) => say(`The draft is still in your Gmail. ${e.message}`, { tone: 'red', href: '/?box=drafts' }));
    setCurrent('');
    onClose();
  }
  const line = 'min-w-0 flex-1 bg-transparent py-0.5 !outline-none placeholder:text-[#767676]';
  return (
    <div {...attaching.drop} className={`flex min-h-0 flex-1 flex-col ${attaching.over ? 'bg-blush' : ''}`} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) { e.preventDefault(); send(); } }}>
      <div className="px-5 py-3">
        <AddressRow
          ref={to}
          id="write-to"
          name="To"
          wide
          placeholder="Name, company or email address"
          list={head.to}
          left={left}
          onList={(list) => change({ to: list })}
          onLeft={setLeft}
          onPick={(p) => { setPicked([...picked, p]); (head.subject ? body : subject).current?.focus(); }}
        >
          <CopyButtons state={copying} />
        </AddressRow>
        <CopyRows state={copying} wide />
        <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
          <label htmlFor="write-subject" className="w-14 text-muted">Subject</label>
          <input ref={subject} id="write-subject" autoComplete="off" maxLength={300} className={line} value={head.subject} onChange={(e) => change({ subject: e.target.value })} />
        </div>
      </div>
      <textarea
        ref={body}
        aria-label="Your email"
        placeholder="Write your email"
        maxLength={10_000}
        className="block min-h-[min(24rem,42dvh)] w-full flex-1 resize-none overflow-y-auto border-t border-line bg-transparent px-5 py-3 text-[15px] leading-relaxed !outline-none [field-sizing:content] placeholder:text-[#767676]"
        value={text}
        onChange={(e) => { setText(e.target.value); saveDraft(key, e.target.value); }}
        onPaste={attaching.paste}
        onKeyDown={formatKey}
      />
      {picked.some((p) => p.first && head.to.includes(p.email.toLowerCase())) && <p className="px-5 pb-3 text-muted">They&apos;re on your contact list, so this counts as their first email. The template won&apos;t go to them as well.</p>}
      <SignatureLine state={signing} className="px-5 pb-3" />
      {forward && (
        <div className="mx-5 mb-3 flex items-center gap-3 rounded-lg bg-wash px-3 py-2 text-sm">
          <Glyph name="forward" />
          <p className="min-w-0 flex-1 truncate" title={forward.files.join(', ')}>The email from {forward.from} goes along under this{forward.files.length > 0 && `, with ${forward.files.length === 1 ? forward.files[0] : plural(forward.files.length, 'file')}`}.</p>
          <button type="button" aria-label="Don't forward it" className="text-muted hover:text-ink" onClick={() => { setForward(null); saveDraft(`${key}.forward`, ''); }}>×</button>
        </div>
      )}
      <AttachedFiles state={attaching} className="px-5 pb-3" />
      <DraftChoice id={key} state={saving} onTheirs={() => window.dispatchEvent(new Event(COMPOSE_EVENT))} className="px-5 pb-3" />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-4">
        <SendButton disabled={!canSend} onSend={() => send()} onLater={send}>Send</SendButton>
        <Format box={body} /><AttachButton state={attaching} />
        <span className="ml-auto flex items-baseline gap-4">
          <DraftNote state={saving} />
          <button type="button" className="text-muted hover:text-ink hover:underline" onClick={discard}>Discard</button>
        </span>
      </div>
    </div>
  );
}
