'use client';

import Link from 'next/link';
import { glanceHtml } from '@/lib/letter';
import { useEffect, useState } from 'react';
import { loadLater, move, sendNow, takeBack, useLater, type Later } from '@/lib/later';
import { poll } from '@/lib/poll';
import { sayWhen } from '@/lib/when';
import { TimeForm } from './SendButton';
import { Button, linkCls, Loading, Notice, plural } from './ui';

/** One email that is set for later: when it goes, or why it didn't, and what can still be done. */
export function LaterCard({ l, inThread }: { l: Later; inThread?: boolean }) {
  const { quick } = useLater();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const run = async (work: () => Promise<boolean>) => {
    setBusy(true);
    if (await work()) setPicking(false);
    setBusy(false);
  };
  return (
    <div className={inThread ? 'mt-3 rounded-xl bg-white px-5 py-4 text-sm shadow-[0_1px_3px_rgb(0_0_0/0.14),0_4px_12px_-4px_rgb(0_0_0/0.12)] ring-1 ring-black/5' : 'border-b border-line px-5 py-4 text-sm'}>
      {!inThread && <p className="truncate"><b className="font-bold">To: {l.who}</b><span className="ml-3">{l.subject || '(no subject)'}</span></p>}
      <p role={l.problem ? 'alert' : undefined} className={l.problem ? 'text-red-700' : inThread ? 'font-semibold' : 'mt-0.5 text-[#1c7a4a]'}>
        {l.problem ? `Not sent. ${l.problem.replace(/\.$/, '')}.` : l.sending ? 'Sending now' : new Date(l.at) <= new Date() ? 'Going out in a few minutes' : `Going out ${sayWhen(l.at)}`}
      </p>
      <p className={`mt-1 whitespace-pre-wrap break-words text-muted ${inThread ? 'max-h-60 overflow-y-auto' : 'line-clamp-2'}`} dangerouslySetInnerHTML={{ __html: glanceHtml(l.text) }} />
      {l.files > 0 && <p className="mt-1 text-xs text-muted">{plural(l.files, 'file')} attached</p>}
      {!l.sending && (
        <div className="mt-3">
          {picking ? (
            <TimeForm start={l.problem ? (quick[0]?.at ?? l.at) : l.at} label="Set time" onPick={(at) => void run(() => move(l, at))} onCancel={() => setPicking(false)} />
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!l.outdated && <Button variant="secondary" disabled={busy} onClick={() => setPicking(true)}>Change time</Button>}
              {!l.outdated && <Button variant="secondary" disabled={busy} onClick={() => window.confirm(`Send this to ${l.who} now?`) && void run(() => sendNow(l))}>Send now</Button>}
              <Button variant="secondary" disabled={busy} onClick={() => void run(() => takeBack(l))}>Take back and edit</Button>
              {!inThread && l.page && <Link className={`${linkCls} px-2`} href={l.page}>Open conversation</Link>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Everything you set for later, soonest first. */
export function Scheduled() {
  const { list, error } = useLater();
  useEffect(() => {
    void loadLater();
    return poll(loadLater, 60_000);
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-line px-4 md:pl-5"><h1 className="font-sans text-[15px] font-bold tracking-normal">Scheduled</h1></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <div className="p-4"><Notice tone="red">{error}</Notice></div>}
        {!list && !error && <Loading what="scheduled emails" />}
        {list?.map((l) => <LaterCard key={l.id} l={l} />)}
        {list?.length === 0 && <p className="grid min-h-64 place-items-center px-6 text-center text-sm text-muted">Nothing scheduled. When you write an email, click the arrow beside Send to pick a time.</p>}
      </div>
    </div>
  );
}
