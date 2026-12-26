'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Glyph } from './Glyph';

/*
 * Moving pictures of the app for the landing page. Each is drawn from one number, the milliseconds since it
 * began, so pausing is just not counting. The companies and people are made up.
 */

/** Counts up while the element is on screen. Loops, or stops at the end. Someone who asked for less motion sees the `rest` moment. */
export function useClock(length: number, { loop = false, playing = true, rest = length }: { loop?: boolean; playing?: boolean; rest?: number } = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!playing || !ref.current) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let last = 0;
    const step = (at: number) => {
      // Skipping every other frame is plenty for typing. A long gap means the tab was away, not that time passed.
      if (at - last > 30) {
        const passed = last ? Math.min(at - last, 100) : 0;
        last = at;
        setNow((n) => (loop ? (n + passed) % length : Math.min(n + passed, length)));
      }
      frame = requestAnimationFrame(step);
    };
    const seen = new IntersectionObserver(([e]) => {
      cancelAnimationFrame(frame);
      last = 0;
      if (!e.isIntersecting) return;
      if (calm) setNow(rest);
      else frame = requestAnimationFrame(step);
    }, { threshold: 0.35 });
    seen.observe(ref.current);
    return () => {
      seen.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [length, loop, playing, rest]);
  return [ref, now] as const;
}

/** How far through something that starts at `from` and takes `ms`, from 0 to 1. */
export const part = (now: number, from: number, ms: number) => Math.min(1, Math.max(0, (now - from) / ms));
export const typed = (text: string, now: number, from: number, perLetter = 24) => text.slice(0, Math.floor(Math.max(0, now - from) / perLetter));
export const during = (now: number, from: number, ms = 260) => now >= from && now < from + ms;
export const Caret = () => <span className="ml-px inline-block h-[1.1em] w-px translate-y-[0.2em] bg-scarlet" />;

function PauseButton({ playing, onClick }: { playing: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={playing ? 'Pause animation' : 'Play animation'} onClick={onClick} className="mt-4 grid size-9 place-items-center rounded-full border-2 border-ink motion-reduce:hidden">
      <svg aria-hidden viewBox="0 0 12 12" className="size-3 fill-ink"><path d={playing ? 'M2 1h2.5v10H2zM7.500 1H10v10H7.500z' : 'M3 1l8 5-8 5z'} /></svg>
    </button>
  );
}

/** Two pieces of the HackUTD gradient side by side, with dashed lines running across. */
export function Backdrop({ still = false }: { still?: boolean }) {
  return (
    <div aria-hidden className={`absolute inset-0 -z-10 overflow-hidden ${still ? '[&_*]:[animation-play-state:paused]' : ''}`}>
      <div className="absolute inset-y-0 left-0 w-[57%] overflow-hidden"><div className="drift size-full bg-[url(/brand/gradient.webp)] bg-[length:330%_260%] bg-[position:96%_42%]" /></div>
      <div className="absolute inset-y-0 right-0 w-[43%] overflow-hidden"><div className="drift size-full bg-[url(/brand/gradient.webp)] bg-[length:260%_230%] bg-[position:12%_78%] [animation-direction:alternate-reverse]" /></div>
      <svg viewBox="0 0 1100 680" preserveAspectRatio="none" className="absolute inset-0 size-full fill-none stroke-white/80">
        <path className="dashes" vectorEffect="non-scaling-stroke" strokeWidth="2" strokeDasharray="7 7" d="M250 0V680" />
        <path className="dashes" vectorEffect="non-scaling-stroke" strokeWidth="2" strokeDasharray="7 7" d="M420 500C560 700 860 700 1100 420" />
      </svg>
    </div>
  );
}

const SCENES = [
  {
    from: 'Dana Whitfield', when: '20 min ago',
    email: 'Happy to talk, are you free Thursday afternoon? Also curious whether sponsors can run a workshop.',
    label: 'AI draft', to: 'to Dana',
    draft: 'Hi Dana,\n\nThursday at 2 works great. And yes, sponsors can run a workshop on Saturday morning. Want me to hold a slot for you?\n\nThanks,\nPriya',
    send: 'Send reply', sent: 'Reply sent',
  },
  {
    from: 'You', when: '6 days ago',
    email: "Hi Omar, I'm Priya from HackUTD, UT Dallas's student hackathon. We'd love to explore a partnership with Harborview.",
    label: 'Follow-up', to: 'to Omar',
    draft: "Hi Omar,\n\nI wanted to follow up on my last email about HackUTD. Is this something you'd be open to, or is there someone better for me to talk to?\n\nThanks,\nPriya",
    send: 'Send follow-up', sent: 'Follow-up sent',
  },
];
const SCENE = 8_500;

const Envelope = ({ className = '' }: { className?: string }) => <svg viewBox="0 0 24 18" className={className}><path d="M2 0h20a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="currentColor" /><path d="M2 3l10 7 10-7" fill="none" stroke="var(--flap)" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" /></svg>;

/** A point along the curved dashed line, as a share of the panel. */
function alongCurve(p: number) {
  const q = 1 - p;
  const mix = (a: number, b: number, c: number, d: number) => q ** 3 * a + 3 * q * q * p * b + 3 * q * p * p * c + p ** 3 * d;
  return { left: `${mix(420, 560, 860, 1100) / 11}%`, top: `${mix(500, 700, 700, 420) / 6.8}%` };
}

/** The hero: an email comes in, the answer writes itself, and it goes. */
export function DraftDemo() {
  const [playing, setPlaying] = useState(true);
  const [ref, now] = useClock(SCENE * SCENES.length, { loop: true, playing, rest: 6_000 });
  const s = SCENES[Math.floor(now / SCENE)];
  const t = now % SCENE;
  const text = typed(s.draft, t, 1_900);
  const inside = part(t, 0, 450) * (1 - part(t, SCENE - 350, 350));
  return (
    <div>
      <div ref={ref} aria-hidden className="relative isolate overflow-hidden rounded-2xl px-4 pb-16 text-left md:rounded-3xl md:px-[12%] md:pb-28">
        <Backdrop still={!playing} />
        {t > 6_900 && <span className="absolute -ml-5 -mt-4 w-10 text-white drop-shadow-lg [--flap:#e00053]" style={{ ...alongCurve(part(t, 6_900, 1_500) ** 1.4), rotate: `${20 - 50 * part(t, 6_900, 1_500)}deg` }}><Envelope /></span>}
        <div className="relative flex h-[38rem] flex-col rounded-b-xl bg-white px-5 pb-5 pt-7 text-[15px] leading-relaxed shadow-[0_12px_40px_rgb(0_0_0/0.18)] md:h-[35rem] md:rounded-b-2xl md:px-10 lg:h-[31rem] md:pb-7 md:text-[17px]">
          <div className="flex min-h-0 flex-1 flex-col" style={{ opacity: inside, transform: `translateY(${(1 - part(t, 0, 450)) * 14}px)` }}>
            <p className="flex justify-between gap-4"><b>{s.from}</b><span className="text-sm text-muted">{s.when}</span></p>
            <p className="mt-2">{s.email}</p>
            <div className="mt-6 border-t border-line pt-6" style={{ opacity: part(t, 1_300, 400) }}>
              <p><b className="shine bg-clip-text text-transparent">{s.label}</b> <b>{s.to}</b></p>
              <p className="mt-3 whitespace-pre-wrap">{text}{text.length < s.draft.length && <Caret />}</p>
            </div>
          </div>
          <p data-actions className="flex items-center gap-6 pt-4 text-[15px] text-muted">
            {t > 7_000 ? <b className="py-1.5 text-ink">{s.sent}</b> : <b className={`rounded-md bg-ink px-3.5 py-1.5 text-white transition-transform ${during(t, 6_650, 350) ? 'scale-95' : ''}`} style={{ opacity: text ? 1 : 0.35 }}>{s.send}</b>}
            <span>{t > 7_000 ? 'Undo' : 'Draft with AI'}</span>
          </p>
        </div>
      </div>
      <PauseButton playing={playing} onClick={() => setPlaying(!playing)} />
    </div>
  );
}

const MAIL = [
  ['Northwind', 'Happy to talk, are you free Thursday?', '20 min'],
  ['Cobalt Bank', 'Can you send the prices?', '3 hours'],
  ['Fernhill Labs', 'Passing this to our campus team', 'yesterday'],
  ['Atlas & Co', 'You answered. How did it go?', '2 days'],
];
const KEYS = [['J', 'Next'], ['K', 'Back'], ['E', 'Done'], ['Enter', 'Open'], ['R', 'Reply']];
/** What gets pressed, and when. */
const PRESSES: [number, string][] = [[1_200, 'J'], [2_100, 'J'], [3_200, 'E'], [4_400, 'K'], [5_400, 'Enter'], [6_600, 'R']];

/** The inbox, worked from the keyboard. */
export function InboxDemo() {
  const [playing, setPlaying] = useState(true);
  const [ref, now] = useClock(11_000, { loop: true, playing, rest: 100 });
  const pressed = (i: number) => now >= PRESSES[i][0];
  const row = pressed(3) ? 1 : pressed(1) ? 2 : pressed(0) ? 1 : 0;
  const done = pressed(2);
  const current = done && row === 2 ? 3 : row;
  const open = pressed(4);
  const reply = 'Hi Lena, sharing our sponsor packet here. Happy to walk you through it on a call.';
  return (
    <div>
      <ul aria-hidden className="mb-10 flex flex-wrap justify-center gap-x-7 gap-y-3 text-[15px] md:mb-14">
        {KEYS.map(([k, does]) => {
          const down = PRESSES.some(([at, key]) => key === k && during(now, at));
          return <li key={k} className="flex items-center gap-2.5"><kbd className={`grid h-9 min-w-9 place-items-center rounded-lg px-2.5 font-sans text-sm transition duration-100 ${down ? 'translate-y-0.5 bg-ink text-white' : 'bg-white shadow-[0_2px_0_#cfcfd3]'}`}>{k}</kbd>{does}</li>;
        })}
      </ul>
      <div ref={ref} aria-hidden className="relative isolate overflow-hidden rounded-2xl px-4 pt-10 text-left md:rounded-3xl md:px-14 md:pt-20">
        <Backdrop still={!playing} />
        <div className="relative flex h-80 overflow-hidden rounded-t-xl bg-white text-sm shadow-[0_0_50px_rgb(0_0_0/0.2)] md:h-[25rem]">
          <div className="hidden w-14 shrink-0 flex-col items-center gap-6 pt-6 text-muted sm:flex"><span className="-mt-2 grid size-10 place-items-center rounded-xl bg-[#ffc7da] text-ink"><Glyph name="write" /></span><Glyph name="inbox" /><Glyph name="todo" /><Glyph name="star" /><Glyph name="sent" /></div>
          <div className="relative min-w-0 flex-1">
            <div className="transition-opacity duration-200" style={{ opacity: open ? 0 : 1 }}>
              <p className="flex gap-6 whitespace-nowrap px-6 pb-4 pt-5 text-[15px] text-muted"><b className="text-ink">Replies <Count>{done ? 3 : 4}</Count></b><span>Follow-ups <Count>2</Count></span><span className="max-sm:hidden">New <Count>11</Count></span><span className="max-sm:hidden">Team chat</span></p>
              {MAIL.map(([who, what, when], i) => (
                <p key={who} className={`grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-3 overflow-hidden px-6 transition-[height,opacity] duration-300 md:grid-cols-[11rem_minmax(0,1fr)_auto] ${i === 2 && done ? 'h-0 opacity-0' : 'h-11'} ${i === current ? 'bg-[#f1f1f3] shadow-[inset_2px_0_var(--color-scarlet)]' : ''}`}><b className="truncate">{who}</b><span className="truncate">{what}</span><span className="text-xs text-muted">{when}</span></p>
              ))}
            </div>
            <div className="absolute inset-0 overflow-hidden bg-[#f7f7f7] px-5 pt-6 transition duration-200 md:px-12" style={{ opacity: open ? 1 : 0, transform: open ? 'none' : 'translateY(10px)' }}>
              <p className="text-xl font-bold">Cobalt Bank</p>
              <div className="mt-4 rounded-lg border border-line bg-white p-4 leading-relaxed"><p className="flex justify-between"><b>Lena Ortiz</b><span className="text-xs text-muted">3 hours ago</span></p><p className="mt-1">Can you send the prices?</p></div>
              <div className="mt-3 rounded-lg bg-white p-4 leading-relaxed shadow-[0_8px_30px_-8px_rgb(0_0_0/0.25)] transition duration-200" style={{ opacity: pressed(5) ? 1 : 0, transform: pressed(5) ? 'none' : 'translateY(10px)' }}><p className="text-muted">Reply to Lena</p><p className="mt-1.5 min-h-12">{typed(reply, now, 7_000, 28)}<Caret /></p></div>
            </div>
          </div>
        </div>
      </div>
      <PauseButton playing={playing} onClick={() => setPlaying(!playing)} />
    </div>
  );
}
const Count = ({ children }: { children: ReactNode }) => <span className="ml-1 text-xs font-normal text-muted">{children}</span>;

const CHAT: [string, ReactNode, number][] = [
  ['Priya', <><b className="text-[#c80049]">@Marcus</b> didn&apos;t you intern here?</>, 300],
  ['Marcus', "Yes! Dana runs campus events. Mention the workshop track, she'll like that.", 2_200],
  ['Priya', 'Perfect, adding it now', 3_900],
];

/** Messages arriving one at a time. Plays once. */
export function ChatDemo() {
  const [ref, now] = useClock(4_500);
  return (
    <div ref={ref} className="w-full rounded-tl-xl bg-white p-6 text-[15px] leading-relaxed shadow-[0_0_30px_rgb(0_0_0/0.1)]">
      <p className="font-bold">Team chat</p>
      <div className="mt-4 space-y-4">
        {CHAT.map(([who, says, at], i) => (
          <div key={i} style={{ opacity: part(now, at - 900, 200), transform: `translateY(${(1 - part(now, at - 900, 300)) * 10}px)` }}>
            <b>{who}</b>
            <p>{now >= at ? says : <span className="text-muted">typing…</span>}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

const DRAFTS = [['Northwind', 'Dana'], ['Cobalt Bank', '{{name}}'], ['Fernhill Labs', 'Ruth']];

/** A lead reads three, leaves out the one with a broken name, and approves the rest. Plays once. */
export function ApproveDemo() {
  const [ref, now] = useClock(5_200);
  const at = now > 3_200 ? 2 : now > 1_300 ? 1 : 0;
  const out = now > 2_400;
  const [org, name] = DRAFTS[at];
  return (
    <div ref={ref} className="grid w-full grid-cols-[34%_minmax(0,1fr)] overflow-hidden rounded-tl-xl bg-white text-sm shadow-[0_0_30px_rgb(0_0_0/0.1)]">
      <div className="pt-5">
        {DRAFTS.map(([who], i) => <p key={who} className={`truncate px-4 py-2.5 font-bold ${i === at ? 'bg-[#f1f1f3] shadow-[inset_2px_0_var(--color-scarlet)]' : ''} ${i === 1 && out ? 'text-muted line-through' : ''}`}>{who}</p>)}
      </div>
      <div className="border-l border-line p-5 leading-relaxed">
        <p className="text-[15px] font-bold">{org} x HackUTD</p>
        <p className="mt-3">Hi <span className={name.startsWith('{') ? 'rounded-sm bg-[#ffe1ea] px-0.5' : ''}>{name}</span>,</p>
        <p className="mt-2">I&apos;m Priya from HackUTD, UT Dallas&apos;s student hackathon. We&apos;d love to explore a partnership with {org}.</p>
        <p className="mt-5"><b className={`inline-block whitespace-nowrap rounded-md px-3 py-1.5 text-white transition ${during(now, 4_300, 300) ? 'scale-95' : ''} ${now > 4_600 ? 'bg-[#1c7a4a]' : 'bg-ink'}`}>{now > 4_600 ? 'Approved 2' : `Approve ${out ? '2 of 3' : 'all 3'}`}</b></p>
      </div>
    </div>
  );
}

/** Which of the fifty write back, and in what order. */
const ANSWERS = [12, 3, 27, 18, 41, 8, 33, 22, 46];

/** Fifty envelopes going out one by one, and some coming back answered. Plays once. */
export function SendingDemo() {
  const [ref, now] = useClock(8_000);
  const sent = Math.min(50, Math.floor(Math.max(0, now - 400) / 90));
  const answered = ANSWERS.filter((_, i) => now > 3_600 + i * 420);
  return (
    <div ref={ref}>
      <div className="grid grid-cols-10 gap-x-2 gap-y-3 md:gap-x-3.5 md:gap-y-5">
        {Array.from({ length: 50 }, (_, i) => {
          const back = answered.includes(i);
          return <Envelope key={i} className={`w-full transition duration-300 [--flap:#1a1a1a] ${back ? '-translate-y-1 scale-110 text-[#ff4d8d]' : i < sent ? 'text-white' : 'translate-y-1.5 text-white/15'}`} />;
        })}
      </div>
      <p className="mt-7 flex flex-wrap gap-x-7 gap-y-1 text-[15px] tabular-nums text-white/75"><span><b className="text-white">{sent}</b> sent</span><span><b className="text-[#ff7dab]">{answered.length}</b> replied</span><span className="ml-auto">Example numbers</span></p>
    </div>
  );
}

/** Two bars racing. Plays once. */
export function ResultsDemo() {
  const [ref, now] = useClock(2_600);
  const grown = 1 - (1 - part(now, 200, 1_600)) ** 3;
  return (
    <div ref={ref} className="rounded-2xl bg-white p-7 md:p-10">
      <p className="text-xl font-bold leading-snug transition-opacity duration-500" style={{ opacity: now > 1_700 ? 1 : 0 }}>Version B is ahead, but not by enough to be sure</p>
      <div className="mt-8 space-y-7">
        {([['Version A', 9, 'bg-va'], ['Version B', 19, 'bg-vb']] as const).map(([name, rate, color]) => (
          <div key={name}>
            <p className="mb-2 flex justify-between text-[15px]"><b>{name}</b><span className="tabular-nums">{Math.round(rate * grown)}% replied</span></p>
            <div className="h-2.5 rounded-full bg-wash"><div className={`h-full rounded-full ${color}`} style={{ width: `${rate * 4 * grown}%` }} /></div>
          </div>
        ))}
      </div>
      <p className="mt-7 text-sm text-muted">Example numbers</p>
    </div>
  );
}
