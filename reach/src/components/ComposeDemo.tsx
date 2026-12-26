'use client';

import { Glyph } from './Glyph';
import { Backdrop, Caret, during, part, typed, useClock } from './LandingDemos';

const BODY = "Hi Dana,\n\nGreat meeting you on Tuesday. Here's the sponsor packet we talked about. The workshop slots are on page 4.\n\nPriya";
const PEOPLE = [['Dana Whitfield', 'Northwind'], ['Daniel Osei', 'Atlas & Co']];

/** An email in someone's own words: two letters find the person, the packet goes along, and it is sent. Plays once. */
export function ComposeDemo({ small = false }: { small?: boolean }) {
  const [ref, now] = useClock(8_200);
  const picked = now > 1_900;
  const text = typed(BODY, now, 3_300, 22);
  const sent = now > 7_700;
  const line = 'flex items-center gap-4 border-b border-line py-2.5';
  return (
    <div ref={ref} className={`relative isolate h-full overflow-hidden ${small ? 'px-6 pt-6' : 'rounded-2xl px-5 pt-10 md:rounded-3xl md:px-10 md:pt-14'}`}>
      <Backdrop />
      <div className="flex h-full min-h-[25rem] flex-col rounded-t-xl bg-white px-6 pb-6 pt-5 text-left text-sm leading-relaxed shadow-[0_0_40px_rgb(0_0_0/0.18)]">
        <p className="pb-1 text-[15px] font-bold">New email</p>
        <div className={`relative ${line}`}>
          <span className="w-12 text-muted">To</span>
          {picked ? <span>Dana Whitfield</span> : <span>{typed('da', now, 600, 260)}<Caret /></span>}
          {now > 1_050 && !picked && (
            <span className="absolute left-14 top-full z-10 -mt-1 block w-60 rounded-lg border border-line bg-white py-1 shadow-lg" style={{ opacity: part(now, 1_050, 150) }}>
              {PEOPLE.map(([name, org], i) => <span key={name} className={`block truncate px-3 py-1.5 ${i ? '' : 'bg-[#f1f1f3]'}`}><b>{name}</b> <span className="text-muted">{org}</span></span>)}
            </span>
          )}
        </div>
        <p className={line}><span className="w-12 text-muted">Subject</span><span>{typed('Sponsor packet for HackUTD', now, 2_300, 32)}</span></p>
        <p className="mt-4 flex-1 whitespace-pre-wrap">{text}{now > 3_300 && text.length < BODY.length && <Caret />}</p>
        <p className="mt-3 h-8 transition duration-300" style={{ opacity: part(now, 6_300, 250), transform: `translateY(${(1 - part(now, 6_300, 250)) * 8}px)` }}><span className="rounded-md bg-[#f1f1f3] px-3 py-1.5"><b>Sponsor packet.pdf</b> <span className="text-xs text-muted">4.2 MB</span></span></p>
        <p className="mt-3 flex items-center gap-4"><b className={`rounded-full px-6 py-1.5 text-white transition ${sent ? 'bg-[#1c7a4a]' : 'bg-ink'} ${during(now, 7_400, 300) ? 'scale-95' : ''}`}>{sent ? 'Sent' : 'Send'}</b><Glyph name="clip" /></p>
      </div>
    </div>
  );
}
