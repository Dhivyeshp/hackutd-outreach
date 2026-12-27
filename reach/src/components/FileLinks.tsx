'use client';

import { useState } from 'react';
import { sizeText } from '@/lib/file-types';
import { say } from '@/lib/outbox';
import { Glyph } from './Glyph';

interface Attached { name: string; size: number; src: string }

/** Read here first instead of just following the link, so a problem is said out loud and not saved as a broken file. */
async function save(f: Attached): Promise<void> {
  const res = await fetch(f.src).catch(() => null);
  if (!res?.ok) {
    const why = (await res?.json().catch(() => null)) as { error?: string } | null;
    throw new Error(why?.error ?? "Can't reach the server. Check your connection");
  }
  const blob = await res.blob();
  // Gmail's size can be off by a little, but half a file is no use to anyone.
  if (blob.size < f.size * 0.95) throw new Error(`${f.name} didn't arrive in one piece. Try again, or open it in Gmail`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Files on an email. A click downloads them. */
export function FileLinks({ files }: { files: readonly Attached[] }) {
  const [busy, setBusy] = useState('');
  if (!files.length) return null;
  const get = async (f: Attached) => {
    setBusy(f.src);
    await save(f).catch((e: Error) => say(e.message, { tone: 'red' }));
    setBusy('');
  };
  return (
    <ul aria-label="Attached files" className="mt-3 flex flex-wrap gap-2 text-sm">
      {files.map((f) => (
        <li key={f.src} className="max-w-full">
          <button type="button" title={`Download ${f.name}`} disabled={!!busy} aria-busy={busy === f.src} onClick={() => void get(f)} className="flex max-w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-left hover:bg-wash disabled:opacity-60">
            <Glyph name="draft" />
            <span className="min-w-0 truncate font-medium">{f.name}</span>
            <span className="shrink-0 text-xs text-muted">{busy === f.src ? 'Downloading' : sizeText(f.size)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
