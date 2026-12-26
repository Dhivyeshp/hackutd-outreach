'use client';

import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { ACCEPT, MAX_FILES, MAX_MAIL, sizeText, type ChatFileInfo } from '@/lib/file-types';
import { draftOf, saveDraft } from '@/lib/outbox';
import { uploadForMail } from '@/lib/upload';
import { Glyph } from './Glyph';

const kept = (key: string): ChatFileInfo[] => {
  try {
    return JSON.parse(draftOf(`${key}.files`) || '[]') as ChatFileInfo[];
  } catch {
    return [];
  }
};

/** Picking, dropping and pasting files onto an email. The list itself is kept by whoever uses this. */
export function useAttach(files: readonly ChatFileInfo[], change: (next: (now: ChatFileInfo[]) => ChatFileInfo[]) => void) {
  const [uploading, setUploading] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  async function add(picked: File[]) {
    if (!picked.length || uploading) return;
    setError('');
    if (files.length + picked.length > MAX_FILES) return setError(`Up to ${MAX_FILES} files on one email.`);
    if ([...files, ...picked].reduce((n, f) => n + f.size, 0) > MAX_MAIL) return setError(`Files on one email can be up to ${sizeText(MAX_MAIL)} together. Put bigger ones in Google Drive and paste the link.`);
    try {
      for (const f of picked) {
        setUploading(f.name);
        const saved = await uploadForMail(f);
        change((now) => [...now, saved]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading('');
    }
  }
  return {
    files, uploading, error, over, add,
    remove: (id: string) => {
      setError('');
      change((now) => now.filter((f) => f.id !== id));
    },
    drop: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void add([...e.dataTransfer.files]);
      },
    },
    paste: (e: ClipboardEvent) => {
      if (!e.clipboardData.files.length || e.clipboardData.getData('text/plain')) return;
      e.preventDefault();
      void add([...e.clipboardData.files]);
    },
  };
}
export type Attaching = ReturnType<typeof useAttach>;

/** Files on the reply being written, kept with its draft. */
export function useDraftFiles(key: string) {
  const [files, setFiles] = useState(() => kept(key));
  const attaching = useAttach(files, (next) =>
    // From what is stored, not what is on screen: an upload can finish after a few others changed the list.
    {
      const now = next(kept(key));
      saveDraft(`${key}.files`, now.length ? JSON.stringify(now) : '');
      setFiles(now);
    },
  );
  return { ...attaching, reload: () => setFiles(kept(key)) };
}

export function AttachedFiles({ state: s, className = '' }: { state: Attaching; className?: string }) {
  if (!s.files.length && !s.uploading && !s.error) return null;
  return (
    <div className={`space-y-1.5 text-sm ${className}`}>
      {s.files.length > 0 && (
        <ul aria-label="Attached files" className="flex flex-wrap gap-1.5">
          {s.files.map((f) => (
            <li key={f.id} className="flex max-w-full items-center gap-2 rounded-lg bg-wash py-1.5 pl-3 pr-2">
              <span className="truncate font-medium">{f.name}</span>
              <span className="shrink-0 text-xs text-muted">{sizeText(f.size)}</span>
              <button type="button" aria-label={`Remove ${f.name}`} className="text-muted hover:text-ink" onClick={() => s.remove(f.id)}>×</button>
            </li>
          ))}
        </ul>
      )}
      {s.uploading && <p role="status" className="truncate text-muted">Uploading {s.uploading}…</p>}
      {s.error && <p role="alert" className="text-red-700">{s.error}</p>}
    </div>
  );
}

export function AttachButton({ state: s, label }: { state: Attaching; label?: string }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" aria-label={label ?? 'Attach files to this email'} title="Attach files, or drop or paste them here" disabled={!!s.uploading} onClick={() => picker.current?.click()} className={`flex items-center gap-2 rounded-full hover:bg-wash disabled:opacity-50 ${label ? 'h-9 px-3 font-medium' : 'size-9 justify-center'}`}>
        <Glyph name="clip" />
        {label}
      </button>
      <input ref={picker} type="file" multiple hidden accept={ACCEPT} aria-label="Files for this email" onChange={(e) => { void s.add([...(e.target.files ?? [])]); e.target.value = ''; }} />
    </>
  );
}
