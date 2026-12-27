'use client';

import { useEffect, useRef, useState } from 'react';
import { say } from '@/lib/outbox';
import { editSignature, onEditSignature, saveSignature, useSignature } from '@/lib/sign';
import { Button, inputCls } from './ui';

/** Whether the signature goes on the email being written. On, until it is left out of this one. */
export function useSigning() {
  const text = useSignature();
  const [on, setOn] = useState(true);
  return { text, on: on && !!text, setOn };
}

/** The signature the way it will be under the email. */
export function SignatureLine({ state: s, className = '' }: { state: ReturnType<typeof useSigning>; className?: string }) {
  if (!s.text) return null;
  const link = 'text-xs text-muted hover:text-ink hover:underline';
  if (!s.on) return <p className={className}><button type="button" className={link} onClick={() => s.setOn(true)}>Add signature</button></p>;
  return (
    <div className={`flex items-end justify-between gap-4 text-sm ${className}`}>
      <p role="note" aria-label="Your signature" className="min-w-0 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-muted">--{'\n'}{s.text}</p>
      <span className="flex shrink-0 gap-3">
        <button type="button" className={link} onClick={editSignature}>Edit</button>
        <button type="button" className={link} onClick={() => s.setOn(false)}>Leave out</button>
      </span>
    </div>
  );
}

/** Where the signature is written. */
export function SignatureBox() {
  const saved = useSignature();
  const box = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => onEditSignature(() => { setDraft(null); box.current?.showModal(); }), []);
  const text = draft ?? saved ?? '';
  async function save() {
    setBusy(true);
    try {
      await saveSignature(text.trim());
      box.current?.close();
      say(text.trim() ? 'Signature saved. It goes under the emails you write yourself.' : 'Signature removed.');
    } catch (e) {
      say((e as Error).message, { tone: 'red' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={box} aria-labelledby="signature-title" onKeyDown={(e) => e.stopPropagation()} className="tour m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl bg-white p-7 text-sm text-ink shadow-2xl backdrop:bg-black/40">
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h2 id="signature-title" className="text-xl font-bold">Signature</h2>
        <p className="mt-2 text-muted">Goes under new emails and replies you write yourself. Templates and follow-ups keep their own ending.</p>
        <textarea aria-label="Your signature" autoFocus rows={5} maxLength={1_000} placeholder={'Your name\nWhat you do at HackUTD'} className={`${inputCls} mt-4 !h-auto w-full py-2`} value={text} onChange={(e) => setDraft(e.target.value)} />
        <div className="mt-4 flex gap-2"><Button type="submit" disabled={busy || saved === null}>Save</Button><Button variant="secondary" onClick={() => box.current?.close()}>Cancel</Button></div>
      </form>
    </dialog>
  );
}
