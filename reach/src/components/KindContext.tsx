'use client';

import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { TEAM, type Kind } from '@/lib/kind';
import type { ShellUser } from '@/lib/shell-user';

interface KindState {
  kind: Kind;
  /** False until the remembered choice is read, so pages do not load the wrong list first. */
  ready: boolean;
  setKind: (k: Kind) => void;
  user: ShellUser;
}
const NOBODY: ShellUser = { name: '', email: '', isAdmin: false, leads: [], teams: ['FACULTY', 'SPONSOR'] };

const STORAGE_KEY = 'spark.kind';
const KindCtx = createContext<KindState>({ kind: 'FACULTY', ready: false, setKind: () => {}, user: NOBODY });

/** Which list the app is showing (faculty or sponsors). Remembered in this browser. */
export function KindProvider({ user, children }: { user: ShellUser; children: ReactNode }) {
  const [stored, setKindState] = useState<Kind>('FACULTY');
  const [ready, setReady] = useState(false);
  // A choice remembered from before a role change must not open a team they no longer work with.
  const kind = user.teams.includes(stored) ? stored : user.teams[0];

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === 'SPONSOR') setKindState('SPONSOR');
    } catch {
      /* storage unavailable: keep the default */
    }
    setReady(true);
  }, []);

  const value = useMemo<KindState>(
    () => ({
      kind,
      ready,
      user,
      setKind: (k) => {
        setKindState(k);
        try {
          localStorage.setItem(STORAGE_KEY, k);
        } catch {
          /* ignore */
        }
      },
    }),
    [kind, ready, user],
  );
  return <KindCtx.Provider value={value}>{children}</KindCtx.Provider>;
}

export const useKind = () => useContext(KindCtx);

/**
 * Remounts the page when the list changes, so a slow answer for the old list can never show up under the new one.
 * `keep` opts out, for pages holding something the person typed.
 */
export function KindBoundary({ keep, children }: { keep: boolean; children: ReactNode }) {
  const { kind, ready } = useKind();
  return ready ? <Fragment key={keep ? 'keep' : kind}>{children}</Fragment> : null;
}

const WAITING_EVENT = 'spark:waiting';
/** Lets the approvals page refresh the menu badge the moment something is decided. */
export const announceWaiting = (waiting: Record<Kind, number>) => window.dispatchEvent(new CustomEvent(WAITING_EVENT, { detail: waiting }));

/** Requests waiting for a lead, per team. Stays at zero for everyone else. */
export function useWaiting(isLead: boolean): Record<Kind, number> {
  const [waiting, setWaiting] = useState<Record<Kind, number>>({ FACULTY: 0, SPONSOR: 0 });
  useEffect(() => {
    if (!isLead) return;
    const heard = (e: Event) => setWaiting((e as CustomEvent<Record<Kind, number>>).detail);
    // The badge is a hint, so a failed check just leaves the last number up.
    const check = () => api<{ waiting: Record<Kind, number> }>('/api/admin/approvals?count=1').then((d) => setWaiting(d.waiting), () => {});
    window.addEventListener(WAITING_EVENT, heard);
    void check();
    const t = setInterval(check, 60_000);
    return () => {
      window.removeEventListener(WAITING_EVENT, heard);
      clearInterval(t);
    };
  }, [isLead]);
  return waiting;
}

const READ_EVENT = 'spark:read';
/** Chat was just opened, so the badge on Home is out of date. */
export const announceRead = () => window.dispatchEvent(new Event(READ_EVENT));

/** Contacts with team chat this person hasn't read. */
export function useUnread(): number {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const check = () => api<{ unread: number }>('/api/notices').then((d) => setUnread(d.unread), () => {});
    void check();
    window.addEventListener(READ_EVENT, check);
    const t = setInterval(check, 30_000);
    return () => {
      window.removeEventListener(READ_EVENT, check);
      clearInterval(t);
    };
  }, []);
  return unread;
}

/** Marketing runs the faculty emails, Industry runs sponsorships. Sits along the bottom like the tabs of a spreadsheet. */
export function TeamTabs({ waiting }: { waiting: Record<Kind, number> }) {
  const { kind, setKind, user } = useKind();
  return (
    <div role="group" aria-label="Team" className="flex shrink-0 overflow-x-auto border-t border-zinc-300 bg-wash text-sm md:pl-11">
      {user.teams.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={kind === k}
          onClick={() => setKind(k)}
          className={`whitespace-nowrap border-r border-zinc-300 px-5 py-2 ${kind === k ? 'bg-white shadow-[inset_0_-3px_var(--color-scarlet)]' : 'text-muted hover:text-ink'}`}
        >
          <span className="font-bold">{TEAM[k].name}</span> <span className="hidden sm:inline">{TEAM[k].does.toLowerCase()}</span>
          {waiting[k] > 0 && <span className="ml-2 text-xs font-bold text-ink">{waiting[k]} to approve</span>}
        </button>
      ))}
    </div>
  );
}
