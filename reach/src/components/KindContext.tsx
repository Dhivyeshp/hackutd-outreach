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

/** Marketing runs the faculty emails, Industry runs sponsorships. Every page shows the chosen team's list. */
export function TeamTabs() {
  const { kind, setKind, user } = useKind();
  if (user.teams.length === 1) {
    return (
      <div className="px-2.5 leading-tight">
        <div className="text-sm font-semibold">{TEAM[kind].name}</div>
        <div className="text-xs text-white/70">{TEAM[kind].does}</div>
      </div>
    );
  }
  return (
    <div role="group" aria-label="Team" className="flex rounded-lg bg-white/10 p-0.5">
      {user.teams.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={kind === k}
          onClick={() => setKind(k)}
          className={`flex-1 rounded-md px-2.5 py-1.5 text-left leading-tight ${kind === k ? 'bg-white text-ink' : 'text-white/70 hover:text-white'}`}
        >
          <span className="block text-sm font-semibold">{TEAM[k].name}</span>
          <span className="block text-xs opacity-75">{TEAM[k].does}</span>
        </button>
      ))}
    </div>
  );
}
