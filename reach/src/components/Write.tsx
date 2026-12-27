'use client';

import { useEffect, useRef, useState } from 'react';
import { andOthers, readAddresses } from '@/lib/copies';
import { sendAt } from '@/lib/later';
import { draftOf, dropDraft, saveDraft, sendSoon } from '@/lib/outbox';
import type { Person } from '@/lib/suggest';
import { AddressInput } from './AddressInput';
import { AttachButton, AttachedFiles, useDraftFiles } from './Attach';
import { CopyButtons, CopyRows, useCopies } from './CopyLine';
import { SendButton } from './SendButton';

interface Head {
  to: string;
  subject: string;
}
const CURRENT = 'new.id';
const headOf = (key: string): Head => {
  try {
    return { to: '', subject: '', ...(JSON.parse(draftOf(`${key}.head`) || '{}') as Partial<Head>) };
  } catch {
    return { to: '', subject: '' };
  }
};
/** The unfinished new email, or a fresh one. Kept in this window until it is sent. */
function currentDraft(): string {
  const had = draftOf(CURRENT);
  if (had) return had;
  const id = crypto.randomUUID();
  saveDraft(CURRENT, id);
  return id;
}

/** An email in your own words, to anyone, from your own Gmail. */
export function Write({ reopen, onClose }: { reopen: () => void; onClose: () => void }) {
  const [id] = useState(currentDraft);
  const key = `new.${id}`;
  const [head, setHead] = useState(() => headOf(key));
  const [text, setText] = useState(() => draftOf(key));
  const copying = useCopies(key, []);
  const attaching = useDraftFiles(key);
  const [picked, setPicked] = useState<Person | null>(null);
  const [typing, setTyping] = useState(false);
  const to = useRef<HTMLInputElement>(null);
  const subject = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const change = (next: Partial<Head>) => {
    const now = { ...head, ...next };
    setHead(now);
    saveDraft(`${key}.head`, now.to || now.subject ? JSON.stringify(now) : '');
  };

  useEffect(() => (headOf(key).to ? body.current?.focus() : to.current?.focus()), [key]);
  const { found: people, left } = readAddresses(head.to);
  const problem = left && !typing ? `"${left}" isn't an email address.` : people.length > 1 ? 'One person goes here. Put the others in Cc or Bcc.' : '';
  const canSend = people.length === 1 && !left && !!text.trim() && !copying.unfinished && !attaching.uploading;
  function send(at?: string) {
    if (!canSend || (!head.subject.trim() && !window.confirm('Send this without a subject?'))) return;
    const back = () => {
      saveDraft(CURRENT, id);
      reopen();
    };
    const mail = { own: { type: 'new' as const }, subject: head.subject, id: key, who: andOthers(people[0], copying.copies), text, url: '/api/mail', body: { id, to: people[0], subject: head.subject, text, files: attaching.files.map((f) => f.id), ...copying.copies }, back };
    // The next new email starts empty.
    const away = () => {
      saveDraft(CURRENT, '');
      onClose();
    };
    // Stays open until the time is saved, so nothing is lost if it can't be.
    if (at) return void sendAt(mail, at).then((done) => done && away());
    sendSoon(mail);
    away();
  }
  function discard() {
    if ((text.trim() || attaching.files.length) && !window.confirm('Throw this email away?')) return;
    dropDraft(key);
    saveDraft(CURRENT, '');
    onClose();
  }
  const line = 'min-w-0 flex-1 bg-transparent py-0.5 !outline-none placeholder:text-[#767676]';
  return (
    <div {...attaching.drop} className={`flex min-h-0 flex-1 flex-col ${attaching.over ? 'bg-blush' : ''}`} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) { e.preventDefault(); send(); } }}>
      <div className="px-5 py-3">
        <div className="relative flex items-center gap-2">
          <label htmlFor="write-to" className="w-14 text-muted">To</label>
          <AddressInput
            ref={to}
            id="write-to"
            aria-invalid={!!problem}
            placeholder="Name, company or email address"
            value={head.to}
            onType={(v) => { change({ to: v }); setTyping(true); }}
            onPick={(p) => { change({ to: p.email }); setPicked(p); setTyping(false); (head.subject ? body : subject).current?.focus(); }}
            onBlur={() => setTyping(false)}
          />
          <CopyButtons state={copying} />
        </div>
        {problem && <p role="alert" className="pt-1 text-red-700">{problem}</p>}
        <CopyRows state={copying} wide />
        <div className="mt-2 flex items-center gap-2 border-t border-line pt-2">
          <label htmlFor="write-subject" className="w-14 text-muted">Subject</label>
          <input ref={subject} id="write-subject" autoComplete="off" maxLength={200} className={line} value={head.subject} onChange={(e) => change({ subject: e.target.value })} />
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
      />
      {picked?.first && picked.email === people[0] && <p className="px-5 pb-3 text-muted">They&apos;re on your contact list, so this counts as their first email. The template won&apos;t go to them as well.</p>}
      <AttachedFiles state={attaching} className="px-5 pb-3" />
      <div className="flex items-center gap-3 px-5 pb-4">
        <SendButton disabled={!canSend} onSend={() => send()} onLater={send}>Send</SendButton>
        <AttachButton state={attaching} />
        <button type="button" className="ml-auto text-muted hover:text-ink hover:underline" onClick={discard}>Discard</button>
      </div>
    </div>
  );
}
