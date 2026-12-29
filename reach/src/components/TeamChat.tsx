'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { splitTags, tagBeingTyped, type Taggable } from '@/lib/chat';
import { ApiError, api } from '@/lib/client-api';
import { ACCEPT, MAX_FILE, MAX_FILES, splitLinks, typeOf, type ChatFileInfo } from '@/lib/file-types';
import type { Live } from '@/lib/live';
import { poll } from '@/lib/poll';
import { typingLine } from '@/lib/typing';
import { ChatFiles } from './ChatFiles';
import { Glyph } from './Glyph';
import { announceInbox } from './KindContext';
import { Button, ago, areaCls } from './ui';
import { useLiveChat } from './useLiveChat';

interface Message {
  id: string;
  body: string;
  at: string;
  by: string;
  mine: boolean;
  files: ChatFileInfo[];
}

/** Something else on the page just wrote in the chat. */
export const CHAT_EVENT = 'spark:chat';

/** `url` serves the messages. `empty` says who a tag lets in. */
export function TeamChat({ url, note = 'Only HackUTD sees this.', empty }: { url: string; note?: string; empty: string }) {
  const [chat, setChat] = useState<{ people: Taggable[]; comments: Message[]; live?: Live | null } | null>(null);
  const [text, setText] = useState('');
  const [tag, setTag] = useState<{ from: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<ChatFileInfo[]>([]);
  const [uploading, setUploading] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setChat(await api(url));
      announceInbox();
    } catch (e) {
      setError((e as Error).message);
      // No longer allowed in, so stop listening too.
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) setChat((now) => now && { ...now, live: null });
    }
  }, [url]);
  // Reading marks messages as read, so don't do it behind someone's back in a hidden tab: fetch when they come back.
  const missed = useRef(false);
  const changed = useCallback(() => {
    if (document.visibilityState === 'visible') void load();
    else missed.current = true;
  }, [load]);
  const { typing, connected, sayTyping, saidIt } = useLiveChat(chat?.live, changed);
  useEffect(() => {
    void load();
    const back = () => {
      if (document.visibilityState !== 'visible' || !missed.current) return;
      missed.current = false;
      void load();
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener(CHAT_EVENT, load);
    return () => {
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener(CHAT_EVENT, load);
    };
  }, [load]);
  // While live, the timer is only a safety net.
  useEffect(() => poll(load, connected ? 30_000 : 10_000), [load, connected]);
  const count = chat?.comments.length ?? 0;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [count]);

  const options = tag ? (chat?.people ?? []).filter((p) => p.name.toLowerCase().includes(tag.query.toLowerCase())).slice(0, 6) : [];
  const look = (el: HTMLTextAreaElement) => {
    setTag(tagBeingTyped(el.value, el.selectionStart));
    setActive(0);
  };
  function choose(p: Taggable) {
    if (!tag) return;
    const start = `${text.slice(0, tag.from)}@${p.name} `;
    // Put the cursor back right away, not on the next frame: a fast typist is already on the next word.
    flushSync(() => {
      setText(start + text.slice(tag.from + 1 + tag.query.length).replace(/^ /, ''));
      setTag(null);
    });
    box.current?.focus();
    box.current?.setSelectionRange(start.length, start.length);
  }
  async function add(picked: File[]) {
    if (!picked.length || uploading) return;
    setError('');
    if (files.length + picked.length > MAX_FILES) return setError(`Up to ${MAX_FILES} files on one message`);
    setUploading(true);
    try {
      for (const f of picked) {
        if (!typeOf(f.name)) throw new Error(`SPARK can't take ${f.name}. Try a PDF, an Office document or a picture`);
        if (f.size > MAX_FILE) throw new Error(`${f.name} is over 4 MB. Put it in Google Drive and paste the link here`);
        const saved = await api<ChatFileInfo>(`/api/files?name=${encodeURIComponent(f.name)}`, { file: f });
        setFiles((now) => [...now, saved]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  const ready = !busy && !uploading && (!!text.trim() || files.length > 0);
  async function post() {
    if (!ready) return;
    setBusy(true);
    setError('');
    try {
      await api(url, { body: { body: text, files: files.map((f) => f.id) } });
      setText('');
      saidIt();
      setFiles([]);
      setTag(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    try {
      await api(`${url}?comment=${id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function keys(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((active + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        choose(options[active]);
        return;
      }
      if (e.key === 'Escape') {
        setTag(null);
        return;
      }
    }
    if (e.key === 'Escape') e.currentTarget.blur();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void post();
    }
  }

  return (
    <section
      aria-label="Team chat"
      className={`flex min-h-0 flex-1 flex-col text-[13px] ${over ? 'bg-blush' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); }}
    >
      <h2 className="shrink-0 px-5 pt-5 text-sm font-bold">Team chat</h2>
      <p className="shrink-0 px-5 pb-3 text-xs text-muted">{note}</p>
      <div ref={list} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
        {chat?.comments.map((m) => (
          <div key={m.id} className="rise group">
            <p className="flex items-baseline gap-2">
              <b className="font-bold">{m.by}</b>
              <span className="text-xs text-muted">{ago(m.at)}</span>
              {m.mine && <button type="button" onClick={() => remove(m.id)} className="ml-auto text-xs text-muted opacity-0 hover:underline focus:opacity-100 group-hover:opacity-100">Delete</button>}
            </p>
            <p className="whitespace-pre-wrap break-words">
              {splitTags(m.body, chat.people).map((p, i) => (p.person ? <span key={i} className="bg-blush font-semibold text-[#b80045]">{p.text}</span> : splitLinks(p.text).map((l, j) => (l.href ? <a key={`${i}-${j}`} href={l.href} title={l.href} target="_blank" rel="noopener noreferrer" className="font-medium underline">{l.text}</a> : <Fragment key={`${i}-${j}`}>{l.text}</Fragment>))))}
            </p>
            <ChatFiles files={m.files} />
          </div>
        ))}
        {chat && !count && <p className="text-muted">{empty}</p>}
      </div>
      <div className="relative shrink-0 border-t border-line p-3">
        {error && <p role="alert" className="mb-2 text-red-700">{error}</p>}
        {options.length > 0 && (
          <ul role="listbox" id="tag-people" aria-label="People to tag" className="absolute inset-x-3 bottom-full mb-1 border border-line bg-white py-1 shadow-lg">
            {options.map((p, i) => (
              <li key={p.id} role="option" id={`tag-${p.id}`} aria-selected={i === active} onMouseDown={(e) => { e.preventDefault(); choose(p); }} className={`cursor-pointer px-3 py-1.5 ${i === active ? 'bg-blush font-semibold' : 'hover:bg-wash'}`}>{p.name}</li>
            ))}
          </ul>
        )}
        <textarea
          ref={box}
          className={`${areaCls} h-20 resize-none`}
          id="team-message"
          aria-label="Message to the team"
          aria-controls={options.length ? 'tag-people' : undefined}
          aria-activedescendant={options.length ? `tag-${options[active].id}` : undefined}
          placeholder="Message the team, @ to tag"
          maxLength={2000}
          value={text}
          onChange={(e) => { setText(e.target.value); look(e.target); if (e.target.value.trim()) sayTyping(); }}
          onClick={(e) => look(e.currentTarget)}
          onBlur={() => setTag(null)}
          onKeyDown={keys}
          onPaste={(e) => { if (e.clipboardData.files.length && !e.clipboardData.getData('text/plain')) { e.preventDefault(); void add([...e.clipboardData.files]); } }}
        />
        {files.length > 0 && (
          <ul aria-label="Attached files" className="mt-1 space-y-1">
            {files.map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded bg-wash px-2 py-1">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((now) => now.filter((x) => x.id !== f.id))} className="text-xs text-muted hover:underline">Remove</button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-1 flex items-center gap-2">
          <Button className="!h-8" disabled={!ready} onClick={post}>Post</Button>
          <button type="button" aria-label="Attach files" title="Attach files, or drop or paste them here" disabled={uploading} onClick={() => picker.current?.click()} className="grid size-8 place-items-center rounded-full hover:bg-wash disabled:opacity-50"><Glyph name="clip" /></button>
          {uploading && <span role="status" className="text-xs text-muted">Uploading…</span>}
          <span role="status" className="min-w-0 truncate text-xs text-muted">{typingLine(typing)}</span>
          <input ref={picker} type="file" multiple hidden accept={ACCEPT} aria-label="Files to attach" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
      </div>
    </section>
  );
}
