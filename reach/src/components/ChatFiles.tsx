'use client';

import { useRef, useState } from 'react';
import { showable, sizeText, type ChatFileInfo } from '@/lib/file-types';
import { Glyph } from './Glyph';

const src = (f: ChatFileInfo) => `/api/files/${f.id}`;

/** Files on a posted message. Pictures show right there and open bigger on a click, everything else downloads. */
export function ChatFiles({ files }: { files: readonly ChatFileInfo[] }) {
  const [open, setOpen] = useState<ChatFileInfo | null>(null);
  const box = useRef<HTMLDialogElement>(null);
  if (!files.length) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      {files.map((f) =>
        showable(f.type) ? (
          <button key={f.id} type="button" aria-label={`Open ${f.name}`} onClick={() => { setOpen(f); box.current?.showModal(); }} className="block max-w-full">
            {/* eslint-disable-next-line @next/next/no-img-element -- private, so not for the image optimizer */}
            <img src={src(f)} alt={f.name} loading="lazy" className="h-36 max-w-full rounded-lg border border-line bg-wash object-contain" />
          </button>
        ) : (
          <a key={f.id} href={src(f)} download={f.name} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 hover:bg-wash">
            <Glyph name="draft" />
            <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
            <span className="shrink-0 text-xs text-muted">{sizeText(f.size)}</span>
          </a>
        ),
      )}
      <dialog ref={box} aria-label={open?.name} onClose={() => setOpen(null)} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="m-auto max-h-[90vh] max-w-[90vw] rounded-xl bg-white p-3 backdrop:bg-black/60">
        {open && (
          <>
            <div className="mb-2 flex items-center gap-4 text-[13px]">
              <b className="min-w-0 flex-1 truncate">{open.name}</b>
              <a href={src(open)} download={open.name} className="hover:underline">Download</a>
              <button type="button" onClick={() => box.current?.close()} className="hover:underline">Close</button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
            <img src={src(open)} alt={open.name} className="max-h-[78vh] max-w-full object-contain" />
          </>
        )}
      </dialog>
    </div>
  );
}
