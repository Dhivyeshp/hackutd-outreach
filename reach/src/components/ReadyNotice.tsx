'use client';

import { useState } from 'react';
import { api } from '@/lib/client-api';
import { Button, Notice, inputCls, plural } from './ui';

export interface Ready { id: string; name: string; by: string; note: string; count: number; asked: number; sendAt: string | null }
export interface Times { morning: string; nowOk: boolean; hold: string | null }

const DAY_MS = 86_400_000;
/** "tomorrow at 8:00 AM", in this person's own time. */
export function sayWhen(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const away = Math.round((day(d) - day(now)) / DAY_MS);
  return `${away === 0 ? 'today' : away === 1 ? 'tomorrow' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at ${time}`;
}
const forInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** Emails a lead approved. The POC decides when they go out, and can change their mind until then. */
export function ReadyNotice({ r, times, onDone, onError }: { r: Ready; times: Times; onDone: (said: string) => Promise<void>; onError: (said: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [at, setAt] = useState(() => forInput(r.sendAt ?? times.morning));
  const emails = plural(r.count, 'email');
  async function run(work: () => Promise<string>) {
    setBusy(true);
    try {
      await onDone(await work());
      setPicking(false);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const send = (when: string) => run(async () => {
    await api('/api/organizer/ready', { body: { batchId: r.id, when } });
    return times.hold ? `${emails} set. They wait until automatic emails are back on.` : when === 'now' ? `${emails} on the way, one at a time.` : `${emails} will go out ${sayWhen(when)}.`;
  });
  const takeBack = () => window.confirm(`Take back ${emails}? They go back to Contacts, and your lead has to approve them again.`) && void run(async () => {
    await api('/api/activity', { body: { action: 'cancel', batchId: r.id } });
    return `${emails} taken back.`;
  });
  return (
    <Notice tone="green">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-1">
        <div className="min-w-0">
          <p className="font-semibold">{r.sendAt ? `${emails} going out ${sayWhen(r.sendAt)}` : `${emails} ready to send`}</p>
          <p className="mt-0.5">
            {r.by} approved {r.asked > r.count ? `${r.count} of ${r.asked}` : r.count === 1 ? 'it' : 'them'} ({r.name}).{r.note && ` "${r.note}"`}
            {times.hold && ` They won't leave yet: ${times.hold}.`}
          </p>
        </div>
        {picking ? (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void send(new Date(at).toISOString()); }}>
            <input type="datetime-local" required aria-label="When to send" className={`${inputCls} !w-auto`} value={at} onChange={(e) => setAt(e.target.value)} />
            <Button type="submit" disabled={busy || !at}>Set time</Button>
            <Button type="button" variant="secondary" onClick={() => setPicking(false)}>Cancel</Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {!r.sendAt && <Button disabled={busy} onClick={() => void send(times.morning)}>Send {sayWhen(times.morning).replace(':00', '')}</Button>}
            {times.nowOk && <Button variant="secondary" disabled={busy} onClick={() => void send('now')}>Send now</Button>}
            <Button variant="secondary" disabled={busy} onClick={() => setPicking(true)}>{r.sendAt ? 'Change time' : 'Pick a time'}</Button>
            <button type="button" className="px-1 text-sm underline underline-offset-2" disabled={busy} onClick={takeBack}>Take back</button>
          </div>
        )}
      </div>
    </Notice>
  );
}
