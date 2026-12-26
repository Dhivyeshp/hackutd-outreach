import type { CSSProperties, ReactNode } from 'react';
import { ApproveDemo, Backdrop, ChatDemo, DraftDemo, InboxDemo, ResultsDemo, SendingDemo } from './LandingDemos';
import { InstallButton } from './AppSetup';
import { LandingMotion } from './LandingMotion';
import { LogInLink, SignInButton } from './SignInButton';
import { Notice } from './ui';

const LINKS = [['Replies', '#replies'], ['Team chat', '#chat'], ['Approvals', '#approvals'], ['Results', '#results']];

/** What someone sees before they sign in. */
export function LoginScreen({ denied }: { denied: boolean }) {
  return (
    <LandingMotion className="overflow-x-clip bg-[#f2f2f0]">
      <header className="landing-bar sticky top-0 z-20 bg-[#f2f2f0]">
        <div className="mx-auto flex max-w-6xl items-center px-5 py-4 text-[15px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
          <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={112} height={32} className="comet" />
          <nav aria-label="On this page" className="mx-auto hidden gap-8 md:flex">
            {LINKS.map(([label, href]) => <a key={href} className="hover:underline" href={href}>{label}</a>)}
          </nav>
          <span className="max-md:ml-auto"><LogInLink /></span>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pt-14 text-center md:pt-20">
          <h1 className="landing-title mx-auto max-w-4xl text-[clamp(2.75rem,7vw,5.25rem)] text-balance"><Words now>Email 50 sponsors. Forget none of them.</Words></h1>
          <p className="rise mx-auto mt-6 max-w-xl text-lg leading-relaxed text-[#55555c] text-pretty [animation-delay:0.4s]">SPARK is how HackUTD writes to sponsors and professors: from your own Gmail, with your team right beside you.</p>
          <div className="rise mx-auto mt-9 max-w-md [animation-delay:0.5s]">
            {denied && <div className="mb-5 text-left"><Notice tone="red">That sign-in didn&apos;t work. Use the @acmutd.co account you were invited with. If you did, ask an admin to check your invite.</Notice></div>}
            <div className="flex flex-wrap items-center justify-center gap-3">
              <SignInButton />
              <InstallButton className="press h-12 rounded-lg border border-zinc-400 px-5 font-bold hover:bg-white" />
            </div>
            <p className="mt-4 text-sm text-[#55555c]">For invited @acmutd.co accounts.</p>
          </div>
          <div className="arrive mt-12 md:mt-16"><div className="tilt"><DraftDemo /></div></div>
        </section>

        <section id="replies" className="mx-auto mt-24 max-w-6xl scroll-mt-24 px-5 md:mt-36">
          <div className="mx-auto mb-10 max-w-3xl text-center">
            <h2 className="landing-title text-[clamp(2.25rem,5vw,3.75rem)] text-balance"><Words>Your whole day on one short list</Words></h2>
            <p className="in soft mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-[#55555c] text-pretty">Who wrote back, who has gone quiet, and who hasn&apos;t heard from you yet. After five days without an answer, the follow-up is already written. You read it and press send.</p>
          </div>
          <div className="in panel"><InboxDemo /></div>
        </section>

        <div className="mx-auto mt-24 grid max-w-6xl gap-5 px-5 md:mt-36 md:grid-cols-2">
          <Card id="chat" title="Talk about an email next to the email" demo={<ChatDemo />}>Tag whoever knows the sponsor, and they can open the conversation and answer right there. The sponsor never sees a word of it.</Card>
          <Card id="approvals" title="An admin reads it before a sponsor does" demo={<ApproveDemo />}>A team admin opens each first email exactly as it will arrive and leaves out any that aren&apos;t ready. The rest go out one at a time, from each POC&apos;s own address.</Card>
        </div>

        <section className="mx-auto mt-5 max-w-6xl px-5">
          <div className="in panel grid items-center gap-10 rounded-2xl bg-ink p-7 text-white md:grid-cols-2 md:gap-16 md:rounded-3xl md:p-14">
            <div>
              <h2 className="landing-title text-[clamp(1.75rem,3.6vw,2.75rem)] text-balance"><Words>Fifty emails, one at a time</Words></h2>
              <p className="in soft mt-4 text-[17px] leading-relaxed text-white/75 text-pretty">Each one is its own email from a POC&apos;s Gmail, sent a few seconds apart. Watch them go, and see who writes back.</p>
            </div>
            <div aria-hidden className="in soft"><SendingDemo /></div>
          </div>
        </section>

        <section id="results" className="mx-auto grid my-24 max-w-6xl scroll-mt-28 items-center gap-12 px-5 md:my-36 md:grid-cols-2 md:gap-20">
          <div>
            <h2 className="landing-title text-[clamp(2.25rem,5vw,3.75rem)] text-balance"><Words>Find out which email gets answers</Words></h2>
            <p className="in soft mt-5 text-lg leading-relaxed text-[#55555c] text-pretty">Write two versions and SPARK splits your contacts between them. It counts replies, and tells you when the difference is big enough to trust.</p>
          </div>
          <div aria-hidden className="in panel"><ResultsDemo /></div>
        </section>

        <section className="mx-auto max-w-6xl px-5">
          <div className="in panel relative isolate overflow-hidden rounded-2xl px-4 pb-16 text-center md:rounded-3xl md:px-[16%] md:pb-28">
            <Backdrop />
            <div className="rounded-b-xl bg-white px-6 pb-14 pt-16 md:rounded-b-2xl md:pb-20 md:pt-24">
              <h2 className="landing-title text-[clamp(2.25rem,5vw,3.75rem)] text-balance"><Words>Your sponsors are waiting</Words></h2>
              <div className="in soft mt-9"><SignInButton /></div>
            </div>
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 px-5 py-10 text-sm text-[#55555c]">
        <span>SPARK, the Sponsor &amp; Professor Automated Reach Kit</span>
        <span>Made by HackUTD at UT Dallas</span>
      </footer>
    </LandingMotion>
  );
}

/** A headline that comes into focus a word at a time: straight away, or when it is scrolled to. */
const Words = ({ children, now = false }: { children: string; now?: boolean }) =>
  children.split(' ').map((word, i) => <span key={i}><span className={`inline-block ${now ? 'focus-in' : 'in word'}`} style={{ '--i': i } as CSSProperties}>{word}</span> </span>);

const Card = ({ id, title, children, demo }: { id: string; title: string; children: ReactNode; demo: ReactNode }) => (
  <section id={id} className="in panel flex scroll-mt-20 flex-col overflow-hidden rounded-2xl bg-[#e6e6e4] md:rounded-3xl">
    <div className="p-7 md:p-10">
      <h2 className="landing-title text-[clamp(1.75rem,3vw,2.25rem)] text-balance">{title}</h2>
      <p className="in soft mt-4 text-[17px] leading-relaxed text-[#4a4a50] text-pretty">{children}</p>
    </div>
    <div aria-hidden className="mt-auto flex h-80 pl-7 md:pl-10">{demo}</div>
  </section>
);
