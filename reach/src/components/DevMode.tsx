'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client-api';
import { TOURS, type TourKind } from '@/lib/tour';
import { Button, Notice } from './ui';

interface Viewable { id: string; name: string; email: string; access: string; leads: boolean }

/** Leaves by loading the page again, so nothing of the last person is left in the window. */
export async function stopViewing() {
  await api('/api/view', { method: 'DELETE' });
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load is the point
  window.location.assign('/todo');
}

/** For super admins: look at SPARK as someone on the team, or play a role's tour. */
export function DevMode({ onTour, onClose }: { onTour: (t: TourKind) => void; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [people, setPeople] = useState<Viewable[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    box.current?.showModal();
    api<{ people: Viewable[] }>('/api/view').then((d) => setPeople(d.people), (e: Error) => setError(e.message));
  }, []);
  async function view(id: string) {
    setBusy(true);
    try {
      await api('/api/view', { body: { id } });
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load is the point
      window.location.assign('/todo');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const group = (title: string, list: Viewable[]) => list.length > 0 && (
    <section className="mt-5">
      <h3 className="pb-1 text-sm text-muted">{title}</h3>
      <ul>
        {list.map((p) => (
          <li key={p.id} className="flex items-center gap-4 border-t border-line py-2">
            <span className="min-w-0 flex-1"><b className="block truncate font-medium">{p.name}</b><span className="block truncate text-muted">{p.access}</span></span>
            <Button variant="secondary" disabled={busy} aria-label={`View as ${p.name}`} onClick={() => void view(p.id)}>View</Button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <dialog ref={box} aria-labelledby="dev-title" onClose={onClose} onKeyDown={(e) => e.stopPropagation()} className="tour m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl bg-white p-7 text-sm text-ink shadow-2xl backdrop:bg-black/40">
      <div className="flex items-baseline justify-between"><h2 id="dev-title" className="text-xl font-bold">Dev mode</h2><button type="button" className="text-muted hover:text-ink" onClick={() => box.current?.close()}>Close</button></div>
      <p className="mt-2 leading-relaxed text-[#4a4a50]">See SPARK as someone on the team. You can look but not change anything, and their own Gmail stays private.</p>
      {error && <div className="mt-4"><Notice tone="red">{error}</Notice></div>}
      {!people && !error && <p className="mt-5 text-muted">Loading the team</p>}
      {people?.length === 0 && <p className="mt-5 text-muted">Nobody else is on a team yet.</p>}
      {people && group('Leads', people.filter((p) => p.leads))}
      {people && group('Organizers', people.filter((p) => !p.leads))}
      <section className="mt-6">
        <h3 className="pb-2 text-sm text-muted">Play a welcome tour</h3>
        <div className="flex flex-wrap gap-2">{TOURS.map((t) => <Button key={t} variant="secondary" onClick={() => onTour(t)}>{{ organizer: 'Organizer', admin: 'Lead', super: 'Super admin' }[t]}</Button>)}</div>
      </section>
    </dialog>
  );
}
