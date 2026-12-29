'use client';

import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { poll } from '@/lib/poll';
import { parseKind, type Kind } from '@/lib/kind';
import type { ShellUser } from '@/lib/shell-user';

interface KindState {
  kind: Kind;
  /** False until the remembered choice is read, so pages do not load the wrong list first. */
  ready: boolean;
  setKind: (k: Kind) => void;
  user: ShellUser;
}
const NOBODY: ShellUser = { name: '', email: '', isAdmin: false, leads: [], teams: [], gmailConnected: false, canTidy: false, welcome: null, viewed: false, news: null };

const STORAGE_KEY = 'spark.kind';
const KindCtx = createContext<KindState>({ kind: 'FACULTY', ready: false, setKind: () => {}, user: NOBODY });

/** Which list the app is showing (faculty, sponsors or vendors). Remembered in this browser. */
export function KindProvider({ user, children }: { user: ShellUser; children: ReactNode }) {
  const [stored, setKindState] = useState<Kind>('FACULTY');
  const [ready, setReady] = useState(false);
  // A choice remembered from before a role change must not open a team they no longer work with.
  const kind = user.teams.includes(stored) ? stored : user.teams[0];

  useEffect(() => {
    try {
      setKindState(parseKind(localStorage.getItem(STORAGE_KEY)));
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
  const [waiting, setWaiting] = useState<Record<Kind, number>>({ FACULTY: 0, SPONSOR: 0, LOGISTICS: 0 });
  useEffect(() => {
    if (!isLead) return;
    const heard = (e: Event) => setWaiting((e as CustomEvent<Record<Kind, number>>).detail);
    // The badge is a hint, so a failed check just leaves the last number up.
    const check = () => api<{ waiting: Record<Kind, number> }>('/api/admin/approvals?count=1').then((d) => setWaiting(d.waiting), () => {});
    window.addEventListener(WAITING_EVENT, heard);
    void check();
    const stop = poll(check, 60_000);
    return () => {
      window.removeEventListener(WAITING_EVENT, heard);
      stop();
    };
  }, [isLead]);
  return waiting;
}

const INBOX_EVENT = 'spark:inbox';
/** Something was read or dealt with, so the number beside Inbox is out of date. */
export const announceInbox = () => window.dispatchEvent(new Event(INBOX_EVENT));

/** How many things in the inbox are waiting on this person. */
export function useInboxCount(): number {
  const { kind, ready } = useKind();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!ready) return;
    let stale = false;
    const check = () => api<{ waiting: number }>(`/api/notices?kind=${kind}`).then((d) => !stale && setCount(d.waiting), () => {});
    void check();
    window.addEventListener(INBOX_EVENT, check);
    const stop = poll(check, 30_000);
    return () => {
      stale = true;
      window.removeEventListener(INBOX_EVENT, check);
      stop();
    };
  }, [kind, ready]);
  return count;
}
