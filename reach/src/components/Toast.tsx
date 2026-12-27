'use client';

import Link from 'next/link';
import { hush, useOutbox } from '@/lib/outbox';
import { useKeys } from './Mailbox';

/** Bottom corner: what just happened, and the chance to take it back. */
export function Toast() {
  const { note } = useOutbox();
  useKeys({ z: note?.undo });
  return (
    <div role="status" className="pointer-events-none fixed inset-x-4 bottom-16 z-40 flex sm:right-auto">
      {note && (
        <div className={`rise pointer-events-auto flex items-center gap-5 rounded-[6px] px-5 py-3.5 text-sm text-white shadow-xl ${note.tone === 'red' ? 'bg-red-800' : 'bg-ink'}`}>
          <span className="max-w-md">{note.text}</span>
          {note.undo && <button type="button" className="font-bold underline underline-offset-4" onClick={note.undo}>Undo</button>}
          {note.offer && <button type="button" className="shrink-0 font-bold underline underline-offset-4" onClick={note.offer.run}>{note.offer.label}</button>}
          {note.href && <Link className="font-bold underline underline-offset-4" href={note.href} onClick={hush}>Open</Link>}
          {!note.undo && <button type="button" className="text-white/70 hover:text-white" onClick={hush}>Close</button>}
        </div>
      )}
    </div>
  );
}
