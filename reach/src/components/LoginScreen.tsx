import type { ReactNode } from 'react';
import { LogInLink, SignInButton } from './SignInButton';
import { Notice } from './ui';

/** What someone sees before they sign in. The companies and people in the pictures are made up. */
export function LoginScreen({ denied }: { denied: boolean }) {
  return (
    <div className="brand-type overflow-x-clip bg-white">
      <header className="sticky top-0 z-20 bg-[#f0f0f0]/95">
        <div className="mx-auto flex max-w-6xl items-center gap-8 px-5 py-4 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
          <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={112} height={32} className="comet" />
          <nav aria-label="On this page" className="ml-auto hidden gap-7 md:flex">
            <a className="hover:underline" href="#replies">Replies</a>
            <a className="hover:underline" href="#chat">Team chat</a>
            <a className="hover:underline" href="#approvals">Approvals</a>
            <a className="hover:underline" href="#results">Results</a>
          </nav>
          <span className="max-md:ml-auto"><LogInLink /></span>
        </div>
      </header>

      <main>
        <section className="relative isolate bg-[#f0f0f0] px-5 pb-16 pt-12 text-center md:pb-24 md:pt-20">
          <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
            <div className="drift absolute inset-x-0 bottom-0 top-[14%] bg-[url(/brand/gradient.webp)] bg-[length:100%_100%]" />
          </div>
          <h1 className="rise mx-auto max-w-4xl text-[clamp(2.75rem,8vw,6rem)] font-bold leading-[0.95] text-balance">Email 50 sponsors. Forget none of them.</h1>
          <p className="rise mx-auto mt-6 max-w-xl text-lg text-pretty [animation-delay:0.1s]">SPARK is how HackUTD writes to sponsors and professors: from your own Gmail, with your team right beside you.</p>
          <div className="rise mx-auto mt-8 max-w-md [animation-delay:0.2s]">
            {denied && <div className="mb-4 text-left"><Notice tone="red">That sign-in didn&apos;t work. Use the @acmutd.co account you were invited with. If you did, ask an admin to check your invite.</Notice></div>}
            <SignInButton />
            <p className="mt-3 text-sm">For invited @acmutd.co accounts.</p>
          </div>
          <div className="rise mx-auto mt-12 max-w-5xl md:mt-16 [animation-delay:0.3s]"><HeroShot /></div>
        </section>

        <Feature id="replies" title="Your whole day on one short list" shot={<ListShot />}>
          <p>Who wrote back, who has gone quiet, and who hasn&apos;t heard from you yet. Press Enter to open one, R to reply, J for the next.</p>
          <p>After five days without an answer, the follow-up is already written. You read it and press send.</p>
        </Feature>
        <Feature id="chat" flip title="Talk about an email next to the email" shot={<ChatShot />}>
          <p>Every sponsor has a team chat beside the conversation. Tag whoever knows them, and they can open it and answer right there.</p>
          <p>The sponsor never sees a word of it.</p>
        </Feature>
        <Feature id="approvals" title="Leads read it before a sponsor does" shot={<ApproveShot />}>
          <p>POCs pick who to email. The team lead opens each first email exactly as it will arrive, leaves out any that aren&apos;t ready, and approves the rest.</p>
          <p>Then they go out one at a time, from each POC&apos;s own address.</p>
        </Feature>
        <Feature id="results" flip title="Find out which email gets answers" shot={<ResultsShot />}>
          <p>Write two versions and SPARK splits your contacts between them. It counts replies, and tells you when the difference is big enough to trust.</p>
        </Feature>

        <section className="relative isolate overflow-hidden px-5 py-24 text-center md:py-32">
          <div aria-hidden className="absolute inset-0 -z-10 bg-[url(/brand/gradient.webp)] bg-[length:100%_200%] bg-bottom" />
          <div className="mx-auto max-w-2xl rounded-[3px] bg-white px-6 py-12 md:px-12">
            <h2 className="text-4xl font-bold leading-none text-balance md:text-5xl">Your sponsors are waiting</h2>
            <div className="mt-8"><SignInButton /></div>
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-5 py-8 text-sm text-muted">
        <span>SPARK, the Sponsor &amp; Professor Automated Reach Kit</span>
        <span>Made by HackUTD at UT Dallas</span>
      </footer>
    </div>
  );
}

function Feature({ id, title, children, shot, flip = false }: { id: string; title: string; children: ReactNode; shot: ReactNode; flip?: boolean }) {
  return (
    <section id={id} className="mx-auto grid max-w-6xl scroll-mt-16 items-center gap-10 px-5 py-16 md:grid-cols-12 md:gap-16 md:py-28">
      <div className={`md:col-span-5 ${flip ? 'md:order-last' : ''}`}>
        <h2 className="text-4xl font-bold leading-[1.02] text-balance md:text-5xl">{title}</h2>
        <div className="mt-5 space-y-4 text-lg leading-relaxed text-[#444]">{children}</div>
      </div>
      <div aria-hidden className="md:col-span-7">{shot}</div>
    </section>
  );
}

/** A piece of the app, drawn small. Decoration, so it is hidden from screen readers by whoever places it. */
const Frame = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`overflow-hidden rounded-[6px] border border-black/10 bg-white text-left text-[13px] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.35)] ${className}`}>{children}</div>;
const Fake = ({ children, dark = false }: { children: ReactNode; dark?: boolean }) => <span className={`inline-block whitespace-nowrap rounded-[3px] px-3 py-1.5 font-semibold ${dark ? 'bg-ink text-white' : 'border border-line'}`}>{children}</span>;
const Tag = ({ children }: { children: ReactNode }) => <span className="bg-blush font-semibold text-[#b80045]">{children}</span>;

function Chat() {
  return (
    <div className="space-y-4">
      <p><b>Priya</b><br /><Tag>@Marcus</Tag> didn&apos;t you intern here?</p>
      <p><b>Marcus</b><br />Yes! Dana runs campus events. Mention the workshop track, she&apos;ll like that.</p>
      <p><b>Priya</b><br />Perfect, adding it now</p>
    </div>
  );
}

function HeroShot() {
  return (
    <div aria-hidden>
      <Frame>
        <div className="grid md:grid-cols-[minmax(0,1fr)_270px]">
          <div className="flex flex-col p-5 md:px-14 md:py-10">
            <p className="font-display text-3xl font-bold tracking-[-0.04em]">Northwind</p>
            <p className="mt-4 text-muted"><b className="text-ink">You</b> 2 days ago</p>
            <p className="mt-1 text-muted">Hi Dana, I&apos;m Priya from HackUTD, UT Dallas&apos;s student hackathon. We&apos;d love to explore a partnership with Northwind.</p>
            <p className="mt-5"><b>Dana Whitfield</b> <span className="text-muted">20 min ago</span></p>
            <p className="mt-1">Happy to talk, are you free Thursday afternoon? Also curious whether sponsors can run a workshop.</p>
            <div className="mt-6 rounded-[6px] border border-zinc-300 p-4">Hi Dana, Thursday at 2 works great. And yes, sponsors can run a workshop on Saturday morning<span className="ml-px inline-block h-4 w-px translate-y-0.5 bg-scarlet" /></div>
            <p className="mt-3 flex gap-2"><Fake dark>Send reply</Fake><span className="px-3 py-1.5 text-muted">Draft with AI</span></p>
          </div>
          <div className="hidden border-l border-line bg-[#fafafa] p-5 md:block">
            <p className="mb-4 font-display text-lg font-bold">Team chat</p>
            <Chat />
          </div>
        </div>
      </Frame>
    </div>
  );
}

function ListShot() {
  return (
    <Frame className="py-5 text-[14px]">
      <p className="flex gap-5 px-6 pb-4 font-display text-lg tracking-[-0.03em] text-muted"><b className="text-ink">Replies <span className="text-xs text-scarlet">4</span></b><span>Follow-ups <span className="text-xs">2</span></span><span className="max-sm:hidden">New <span className="text-xs">11</span></span></p>
      {[['Northwind', 'Happy to talk, are you free Thursday?', '20 min'], ['Cobalt Bank', 'Can you send the prices?', '3 hours'], ['Fernhill Labs', 'Passing this to our campus team', 'yesterday'], ['Atlas & Co', 'You answered. How did it go?', '2 days']].map(([a, b, c], i) => (
        <p key={a} className={`grid grid-cols-[7.5rem_minmax(0,1fr)_auto] gap-3 px-6 py-2.5 ${i ? '' : 'bg-blush shadow-[inset_3px_0_var(--color-scarlet)]'}`}><b className="truncate">{a}</b><span className="truncate text-muted">{b}</span><span className="text-muted">{c}</span></p>
      ))}
    </Frame>
  );
}

const ChatShot = () => (
  <Frame className="mx-auto max-w-sm bg-[#fafafa] p-6 text-[15px]">
    <p className="mb-5 font-display text-xl font-bold">Team chat</p>
    <Chat />
    <div className="mt-6 border-t border-line pt-4"><div className="rounded-[3px] border border-line bg-white p-3 text-muted">Message the team, @ to tag</div></div>
  </Frame>
);

const ApproveShot = () => (
  <Frame>
    <div className="grid grid-cols-[38%_minmax(0,1fr)]">
      <div className="bg-ink py-4 text-white">
        {[['Northwind', ''], ['Cobalt Bank', 'Left out'], ['Fernhill Labs', '']].map(([a, b], i) => <p key={a} className={`flex justify-between gap-2 px-4 py-2.5 ${i ? '' : 'bg-white/12 shadow-[inset_3px_0_var(--color-scarlet)]'} ${b ? 'text-white/50 line-through' : ''}`}><b>{a}</b><span className="max-sm:hidden">{b}</span></p>)}
      </div>
      <div className="p-5">
        <p className="font-display text-lg font-bold">Northwind x HackUTD</p>
        <p className="mt-3 leading-relaxed text-[#444]">Hi Dana,<br />I&apos;m Priya from HackUTD, UT Dallas&apos;s student hackathon. We&apos;d love to explore a partnership with Northwind.</p>
        <p className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4"><Fake dark>Approve 2 of 3</Fake><Fake>Send it all back</Fake></p>
      </div>
    </div>
  </Frame>
);

const ResultsShot = () => (
  <Frame className="p-6">
    <p className="font-display text-2xl font-bold tracking-[-0.03em]">Version B is ahead, but not by enough to be sure</p>
    <div className="mt-7 space-y-6">
      {([['Version A', 9, 'bg-va'], ['Version B', 19, 'bg-vb']] as const).map(([name, rate, color]) => (
        <div key={name}>
          <p className="mb-1.5 flex justify-between"><b>{name}</b><span>{rate}% replied</span></p>
          <div className="h-3 bg-wash"><div className={`h-full ${color}`} style={{ width: `${rate * 4}%` }} /></div>
        </div>
      ))}
    </div>
    <p className="mt-6 text-muted">Example numbers</p>
  </Frame>
);
