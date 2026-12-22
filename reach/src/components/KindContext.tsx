'use client';

import { createContext, Fragment, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { KIND_LABEL, KINDS, type Kind } from '@/lib/kind';

interface KindState {
  kind: Kind;
  /** False until the remembered choice is read, so pages do not load the wrong list first. */
  ready: boolean;
  setKind: (k: Kind) => void;
}

const STORAGE_KEY = 'spark.kind';
const KindCtx = createContext<KindState>({ kind: 'FACULTY', ready: false, setKind: () => {} });

/** Which list the app is showing (faculty or sponsors). Remembered in this browser. */
export function KindProvider({ children }: { children: ReactNode }) {
  const [kind, setKindState] = useState<Kind>('FACULTY');
  const [ready, setReady] = useState(false);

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
      setKind: (k) => {
        setKindState(k);
        try {
          localStorage.setItem(STORAGE_KEY, k);
        } catch {
          /* ignore */
        }
      },
    }),
    [kind, ready],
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

export function KindSwitch() {
  const { kind, setKind } = useKind();
  return (
    <div role="group" aria-label="Which list" className="inline-flex rounded border border-white/30 p-0.5">
      {KINDS.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={kind === k}
          onClick={() => setKind(k)}
          className={`rounded-sm px-2.5 py-1 text-sm ${kind === k ? 'bg-white font-semibold text-brand' : 'text-white/85 hover:text-white'}`}
        >
          {KIND_LABEL[k]}
        </button>
      ))}
    </div>
  );
}
