'use client';

import { useEffect, useRef, useState } from 'react';
import { say } from '@/lib/outbox';
import { editSignature, onEditSignature, readGmailSignature, saveSignature, useSignature, type Signature } from '@/lib/sign';
import { EmailBody } from './EmailBody';
import { Button, inputCls } from './ui';

/** Whether the signature goes on the email being written. On, until it is left out of this one. */
export function useSigning() {
  const mine = useSignature();
  const [on, setOn] = useState(true);
  const has = !!(mine?.text || mine?.html);
  return { mine: has ? mine : null, on: on && has, setOn };
}

/** The signature the way it will be under the email. */
export function SignatureLine({ state: s, className = '' }: { state: ReturnType<typeof useSigning>; className?: string }) {
  if (!s.mine) return null;
  const link = 'text-xs text-muted hover:text-ink hover:underline';
  if (!s.on) return <p className={className}><button type="button" className={link} onClick={() => s.setOn(true)}>Add signature</button></p>;
  return (
    <div className={`flex items-end justify-between gap-4 text-sm ${className}`}>
      {s.mine.html ? (
        <div role="note" aria-label="Your signature" className="max-h-44 min-w-0 flex-1 overflow-y-auto"><Formatted {...s.mine} /></div>
      ) : (
        <p role="note" aria-label="Your signature" className="min-w-0 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-muted">--{'\n'}{s.mine.text}</p>
      )}
      <span className="flex shrink-0 gap-3">
        <button type="button" className={link} onClick={editSignature}>Edit</button>
        <button type="button" className={link} onClick={() => s.setOn(false)}>Leave out</button>
      </span>
    </div>
  );
}
const Formatted = ({ html, text }: Signature) => <EmailBody html={html} text={text} forwarded from="you" title="Your signature from Gmail" />;

/** Where the signature is written, or copied from Gmail. */
export function SignatureBox() {
  const saved = useSignature();
  const box = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Signature | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  useEffect(() => onEditSignature(() => { setDraft(null); setCopied(false); setWrong(''); box.current?.showModal(); }), []);
  const now = draft ?? saved ?? { text: '', html: '' };
  async function run(what: () => Promise<void>) {
    setBusy(true);
    setWrong('');
    try {
      await what();
    } catch (e) {
      setWrong((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const copy = () => run(async () => { setDraft(await readGmailSignature()); setCopied(true); });
  const save = () => run(async () => {
    const text = now.text.trim();
    // Nothing new was copied, so there's nothing to fetch again.
    if (!now.html || copied) await saveSignature(now.html ? { gmail: true } : { text });
    box.current?.close();
    say(now.html || text ? 'Signature saved. It goes under the emails you write yourself.' : 'Signature removed.');
  });
  const link = 'font-medium underline underline-offset-4 disabled:opacity-50';
  return (
    <dialog ref={box} aria-labelledby="signature-title" onKeyDown={(e) => e.stopPropagation()} className="tour m-auto w-[min(34rem,calc(100vw-2rem))] rounded-2xl bg-white p-7 text-sm text-ink shadow-2xl backdrop:bg-black/40">
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h2 id="signature-title" className="text-xl font-bold">Signature</h2>
        <p className="mt-2 text-muted">Goes under new emails and replies you write yourself. Templates and follow-ups keep their own ending.</p>
        {now.html ? (
          <>
            <div className="mt-4 max-h-64 overflow-y-auto rounded-lg border border-line p-4"><Formatted {...now} /></div>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              <button type="button" className={link} disabled={busy} onClick={copy}>Copy it from Gmail again</button>
              <button type="button" className={link} disabled={busy} onClick={() => { setDraft({ text: now.text.slice(0, 1_000), html: '' }); setCopied(false); }}>Use plain text instead</button>
            </p>
            <p className="mt-2 text-xs text-muted">To change it, edit it in Gmail, then copy it again here.</p>
          </>
        ) : (
          <>
            <textarea aria-label="Your signature" autoFocus rows={5} maxLength={1_000} placeholder={'Your name\nWhat you do at HackUTD'} className={`${inputCls} mt-4 !h-auto w-full py-2`} value={now.text} onChange={(e) => setDraft({ text: e.target.value, html: '' })} />
            <p className="mt-2"><button type="button" className={link} disabled={busy} onClick={copy}>Use my Gmail signature</button> <span className="text-muted">with its logo and formatting</span></p>
          </>
        )}
        {wrong && <p role="alert" className="mt-3 text-red-700">{wrong}</p>}
        <div className="mt-5 flex gap-2"><Button type="submit" disabled={busy || saved === null}>Save</Button><Button variant="secondary" onClick={() => box.current?.close()}>Cancel</Button></div>
      </form>
    </dialog>
  );
}
