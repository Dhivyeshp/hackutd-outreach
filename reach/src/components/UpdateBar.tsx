'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { checkVersion, later, useUpdate } from '@/lib/new-version';
import { useOutbox } from '@/lib/outbox';
import { poll } from '@/lib/poll';

const act = 'font-bold underline underline-offset-4 disabled:opacity-60';

/** SPARK was released while this window was open, or the installed app is an old one. The person picks the moment: they may be in the middle of something. */
export function UpdateBar() {
  const update = useUpdate();
  const sending = Object.keys(useOutbox().sending).length > 0;
  useEffect(() => {
    const look = () => void (document.visibilityState === 'visible' && checkVersion());
    look();
    document.addEventListener('visibilitychange', look);
    const stop = poll(look, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', look);
      stop();
    };
  }, []);
  return (
    <div role="status" className="shrink-0">
      {update && (
        <div className="flex items-center justify-center gap-5 bg-ink px-4 py-2 text-sm text-white">
          <span>{update === 'site' ? 'SPARK was updated' : 'New app version'}</span>
          {update === 'site' ? <button type="button" disabled={sending} className={act} onClick={() => location.reload()}>{sending ? 'Sending your email…' : 'Reload'}</button> : <Link href="/download" className={act}>Download</Link>}
          <button type="button" className="text-white/70 hover:text-white" onClick={() => later(update)}>Later</button>
        </div>
      )}
    </div>
  );
}
