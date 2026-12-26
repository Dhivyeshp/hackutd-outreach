'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client-api';
import { loadRows, mailTime, type MailRowData } from '@/lib/mailbox';
import type { Stage } from '@/lib/stage';
import { deleteTag, editTag, useTags } from '@/lib/tags';
import { mailRow } from './Inbox';
import { MailRows, type MailRow } from './MailList';
import { COLOURS, Dot } from './Tags';
import { Button, inputCls, Loading, Notice, plural } from './ui';

interface Who {
  id: string;
  email: string;
  name: string;
  company: string;
  uni: string;
  title: string;
  stage: Stage;
  notes: string;
  lastReply: string;
  lastReplyAt: string | null;
  sentAt: string | null;
}
const STEP = 30;

/** Everything carrying one tag: the team's contacts, and your own mail. */
export function TagPage({ id }: { id: string }) {
  const all = useTags();
  const router = useRouter();
  const tag = all?.labels.find((l) => l.id === id);
  // As text, so a refresh that changes nothing doesn't fetch it all again.
  const mine = Object.entries(all?.threads ?? {}).filter(([, on]) => on.includes(id)).map(([t]) => t).join(' ');
  const theirs = Object.entries(all?.contacts ?? {}).filter(([, on]) => on.includes(id)).map(([c]) => c).join(' ');
  const threads = useMemo(() => (mine ? mine.split(' ') : []), [mine]);
  const [show, setShow] = useState(STEP);
  const [contacts, setContacts] = useState<Who[] | null>(null);
  const [mail, setMail] = useState<MailRowData[] | null>(null);
  const [error, setError] = useState('');
  const [mailError, setMailError] = useState('');
  const [editing, setEditing] = useState(false);
  const loaded = !!all;

  useEffect(() => {
    if (!loaded) return;
    let stale = false;
    api<{ contacts: Who[] }>(`/api/tags/${id}`).then((d) => !stale && setContacts(d.contacts), (e: Error) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [id, theirs, loaded]);
  useEffect(() => {
    if (!loaded) return;
    let stale = false;
    loadRows(threads.slice(0, show)).then((r) => !stale && setMail(r), (e: Error) => {
      if (stale) return;
      setMail([]);
      setMailError(e.message);
    });
    return () => {
      stale = true;
    };
  }, [threads, show, loaded]);

  if (!all) return <Loading what="tag" />;
  if (!tag) return <p className="p-6 text-sm text-muted">This tag doesn&apos;t exist any more.</p>;
  const has = new Set(theirs.split(' '));
  const rows: MailRow[] = [
    ...(contacts ?? []).filter((c) => has.has(c.id)).map((c) => {
      const org = c.company || c.uni || c.name || c.email;
      const at = c.lastReplyAt ?? c.sentAt;
      return { at: at ? Date.parse(at) : 0, row: { id: c.id, tagging: { to: { contactId: c.id }, title: org }, who: org, what: c.lastReply || [c.name, c.email].filter((x) => x && x !== org).join(', '), when: at ? mailTime(at) : '', about: { org: c.company || c.uni, name: c.name, email: c.email, title: c.title, stage: c.stage, notes: c.notes } } satisfies MailRow };
    }),
    ...(mail ?? []).filter((m) => threads.includes(m.id)).map((m) => ({ at: Date.parse(m.at), row: mailRow(m, 'all') })),
  ].sort((a, b) => b.at - a.at).map((r) => r.row);

  const remove = async () => {
    if (!window.confirm(`Delete the tag "${tag.name}" for everyone? The emails stay where they are.`)) return;
    try {
      await deleteTag(id);
      router.push('/');
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 md:pl-5 py-1.5 text-sm">
        {editing ? (
          <form
            className="flex flex-wrap items-center gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
              try {
                if (name !== tag.name) await editTag(id, { name });
                setEditing(false);
                setError('');
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <input name="name" aria-label="Tag name" autoFocus required maxLength={30} defaultValue={tag.name} className={`${inputCls} !w-48`} />
            <span role="group" aria-label="Colour" className="flex gap-1">
              {COLOURS.map((c, i) => <button key={c.name} type="button" aria-label={c.name} aria-pressed={tag.color === i} onClick={() => editTag(id, { color: i }).catch((e: Error) => setError(e.message))} className={`grid size-7 place-items-center rounded-full ${tag.color === i ? 'ring-2 ring-ink' : 'hover:bg-black/[0.06]'}`}><Dot color={i} /></button>)}
            </span>
            <Button type="submit" className="!h-8">Save</Button>
            <button type="button" onClick={remove} className="text-red-700 hover:underline">Delete tag</button>
          </form>
        ) : (
          <>
            <Dot color={tag.color} />
            <h1 className="font-sans text-[15px] font-bold tracking-normal">{tag.name}</h1>
            {tag.canEdit && <button type="button" onClick={() => setEditing(true)} className="text-muted hover:text-ink hover:underline">Edit</button>}
          </>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(error || mailError) && <div className="space-y-2 p-4">{error && <Notice tone="red">{error}</Notice>}{mailError && <Notice>Your own mail with this tag can&apos;t be shown: {mailError}</Notice>}</div>}
        {!contacts || !mail ? !error && <Loading what="emails" /> : <MailRows rows={rows} />}
        {contacts && mail && threads.length > show && <p className="px-5 py-4 text-sm"><button type="button" className="font-medium hover:underline" onClick={() => setShow(show + STEP)}>Show more of your {plural(threads.length, 'tagged email')}</button></p>}
        {contacts && mail && !rows.length && <p className="grid min-h-64 place-items-center px-6 text-center text-sm text-muted">Nothing has this tag yet. Open an email, or point at one in a list, and press L.</p>}
      </div>
    </div>
  );
}
