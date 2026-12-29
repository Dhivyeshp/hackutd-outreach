'use client';

import Link from 'next/link';
import { useState } from 'react';
import { STAGE_LABEL, STAGES, type Stage } from '@/lib/stage';

export interface Card {
  id: string;
  email: string;
  name: string;
  company: string;
  uni: string;
  notes: string;
  pocName: string;
  stage: Stage;
  assignedToId: string | null;
}

const BAR: Record<Stage, string> = {
  NEW: 'border-ink',
  REACHED_OUT: 'border-[#6c17fe]',
  INTERESTED: 'border-[#ff7a1b]',
  CONFIRMED: 'border-scarlet',
  GHOSTED: 'border-zinc-400',
  REJECTED: 'border-zinc-300',
};

/** One column per status. Drag a card across, or use the dropdown on it (keyboard and phones). */
export function ContactBoard({ cards, counts, pocName, picked, onPick, onMove, onSeeAll }: {
  cards: Card[];
  counts: Partial<Record<Stage, number>>;
  pocName: (c: Card) => string;
  picked: ReadonlySet<string>;
  onPick: (id: string, on: boolean) => void;
  onMove: (id: string, to: Stage) => void;
  onSeeAll: (s: Stage) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const stop = () => {
    setDragging(null);
    setOver(null);
  };
  return (
    <div className="min-h-0 flex-1 overflow-x-auto bg-wash px-4 pt-4">
      <div className="grid h-full min-w-[1230px] grid-cols-6 gap-3">
        {STAGES.map((s) => {
          const own = cards.filter((c) => c.stage === s);
          const total = counts[s] ?? 0;
          return (
            <section
              key={s}
              aria-label={STAGE_LABEL[s]}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                if (over !== s) setOver(s);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const card = cards.find((c) => c.id === dragging);
                stop();
                if (card && card.stage !== s) onMove(card.id, s);
              }}
              className={`flex min-h-0 flex-col border-t-4 ${BAR[s]} ${over === s ? 'bg-black/6' : ''}`}
            >
              <h2 className="flex justify-between py-2 text-sm font-bold tracking-normal">
                {STAGE_LABEL[s]}<span className="tabular-nums text-muted">{total.toLocaleString()}</span>
              </h2>
              <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pb-4">
                {own.map((c) => (
                  <li
                    key={c.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', c.company || c.email);
                      setDragging(c.id);
                    }}
                    onDragEnd={stop}
                    className={`cursor-grab rounded-[3px] bg-white px-3 py-2 text-[13px] ${dragging === c.id ? 'opacity-40' : ''} ${picked.has(c.id) ? 'outline-2 -outline-offset-2 outline-scarlet' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <b className="min-w-0 break-words text-sm font-semibold leading-snug"><Link draggable={false} href={`/c/${c.id}`} className="hover:underline">{c.company || c.uni || c.name || c.email}</Link></b>
                      <input type="checkbox" className="mt-0.5" aria-label={`Select ${c.email || c.company}`} checked={picked.has(c.id)} onChange={(e) => onPick(c.id, e.target.checked)} />
                    </div>
                    <p className="truncate text-muted" title={c.email}>{c.name || c.email || 'No email'}</p>
                    {c.notes && <p className="line-clamp-2">{c.notes}</p>}
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                      <span className="truncate">{pocName(c) || 'No POC'}</span>
                      <select className="max-w-28 shrink-0 cursor-pointer bg-transparent text-right hover:text-ink" aria-label={`Status for ${c.email || c.company}`} value={c.stage} onChange={(e) => onMove(c.id, e.target.value as Stage)}>
                        {STAGES.map((x) => <option key={x} value={x}>{STAGE_LABEL[x]}</option>)}
                      </select>
                    </div>
                  </li>
                ))}
                {total > own.length && (
                  <li><button type="button" className="py-1 text-sm font-medium underline underline-offset-4" onClick={() => onSeeAll(s)}>See all {total.toLocaleString()} in the sheet</button></li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
