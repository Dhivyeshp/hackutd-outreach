'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { TEAM, type Kind } from '@/lib/kind';
import type { Waiting } from '@/lib/resume';
import { Button, Loading, Notice } from './ui';

/** From here on it takes a tick as well as a click. */
const MANY = 50;

/** Asked before sending is switched back on: how many emails that lets go, and with which subject. */
export function ResumeBox({ title, query, onResume, onClose }: { title: string; query: string; onResume: (seen: number) => Promise<void>; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [w, setW] = useState<Waiting | null>(null);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    box.current?.showModal();
    api<Waiting>(`/api/resume?${query}`).then(setW, (e: Error) => setError(e.message));
  }, [query]);
  const many = !!w && w.ready > MANY;
  const n = w?.ready.toLocaleString('en-US');
  async function go() {
    setBusy(true);
    setError('');
    try {
      await onResume(w!.ready);
      box.current?.close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <dialog ref={box} aria-labelledby="resume-title" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} className="tour m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl bg-white p-7 text-ink shadow-2xl">
      <h2 id="resume-title" className="text-lg font-semibold">{title}</h2>
      {error && <div className="mt-4"><Notice tone="red">{error}</Notice></div>}
      {!w ? !error && <Loading what="queue" /> : w.ready === 0 ? (
        <p className="mt-3 text-[15px] leading-relaxed">Nothing is waiting, so no emails go out right now.</p>
      ) : (
        <>
          <div className={`mt-5 rounded-xl p-5 ${many ? 'bg-[#fdebec] text-[#5d1715]' : 'bg-wash'}`}>
            <p className="text-4xl font-semibold tabular-nums tracking-tight">{n}</p>
            <p className="mt-1 text-[15px]">{w.ready === 1 ? 'email' : 'emails'} will start going out, from {w.people === 1 ? "1 person's" : `${w.people} people's`} Gmail{w.allPaused ? ', once a super admin turns them on for everyone too' : ''}.</p>
          </div>
          <ul className="mt-5 space-y-2 text-sm">
            {w.subjects.map((s: { kind: Kind; ready: number; subject: string }) => (
              <li key={s.kind} className="flex justify-between gap-4"><span className="min-w-0 truncate">{TEAM[s.kind].name}: &ldquo;{s.subject}&rdquo;</span><span className="shrink-0 tabular-nums text-muted">{s.ready.toLocaleString('en-US')}</span></li>
            ))}
          </ul>
          <p className="mt-4 text-sm leading-relaxed text-muted">They use the template as it is now and go out a few at a time between 8am and 7pm. You can turn them off again, but an email that has gone out can&apos;t be taken back.</p>
          {many && (
            <label className="mt-5 flex items-start gap-2.5 text-sm font-medium">
              <input type="checkbox" className="mt-0.5" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I checked the template and want to send all {n}
            </label>
          )}
        </>
      )}
      {!!w?.held && <p className="mt-4 text-sm leading-relaxed text-muted">{w.held.toLocaleString('en-US')} stay in the queue, because their team is off, their POC is paused or their Gmail isn&apos;t connected.</p>}
      <div className="mt-7 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => box.current?.close()}>Not now</Button>
        <Button variant={many ? 'danger' : undefined} disabled={!w || busy || (many && !sure)} onClick={() => void go()}>{w?.ready ? `Turn on and send ${n}` : 'Turn on'}</Button>
      </div>
    </dialog>
  );
}
