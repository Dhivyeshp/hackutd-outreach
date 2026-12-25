'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { splitTags, tagBeingTyped, type Taggable } from '@/lib/chat';
import { api } from '@/lib/client-api';
import { announceInbox } from './KindContext';
import { Button, ago, areaCls } from './ui';

interface Message {
  id: string;
  body: string;
  at: string;
  by: string;
  mine: boolean;
}

export function TeamChat({ contactId }: { contactId: string }) {
  const [chat, setChat] = useState<{ people: Taggable[]; comments: Message[] } | null>(null);
  const [text, setText] = useState('');
  const [tag, setTag] = useState<{ from: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const url = `/api/contacts/${contactId}/chat`;

  const load = useCallback(async () => {
    try {
      setChat(await api(url));
      announceInbox();
    } catch (e) {
      setError((e as Error).message);
    }
  }, [url]);
  useEffect(() => {
    void load();
    // Reading marks messages as read, so don't do it behind someone's back in a hidden tab.
    const t = setInterval(() => document.visibilityState === 'visible' && void load(), 10_000);
    return () => clearInterval(t);
  }, [load]);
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
  async function post() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(url, { body: { body: text } });
      setText('');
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
    <section aria-label="Team chat" className="flex min-h-0 flex-1 flex-col text-[13px]">
      <h2 className="shrink-0 px-5 pt-5 text-sm font-bold">Team chat</h2>
      <p className="shrink-0 px-5 pb-3 text-xs text-muted">Only HackUTD sees this.</p>
      <div ref={list} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4">
        {chat?.comments.map((m) => (
          <div key={m.id} className="group">
            <p className="flex items-baseline gap-2">
              <b className="font-bold">{m.by}</b>
              <span className="text-xs text-muted">{ago(m.at)}</span>
              {m.mine && <button type="button" onClick={() => remove(m.id)} className="ml-auto text-xs text-muted opacity-0 hover:underline focus:opacity-100 group-hover:opacity-100">Delete</button>}
            </p>
            <p className="whitespace-pre-wrap break-words">
              {splitTags(m.body, chat.people).map((p, i) => (p.person ? <span key={i} className="bg-blush font-semibold text-[#b80045]">{p.text}</span> : p.text))}
            </p>
          </div>
        ))}
        {chat && !count && <p className="text-muted">Nobody has said anything yet. Type @ to bring someone in: they can then open this contact and answer here.</p>}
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
          onChange={(e) => { setText(e.target.value); look(e.target); }}
          onClick={(e) => look(e.currentTarget)}
          onBlur={() => setTag(null)}
          onKeyDown={keys}
        />
        <Button className="mt-1 !h-8" disabled={busy || !text.trim()} onClick={post}>Post</Button>
      </div>
    </section>
  );
}
