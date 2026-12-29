'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/client-api';
import { TEAM, type Kind } from '@/lib/kind';
import type { ShellUser } from '@/lib/shell-user';
import { rank, type TourKind } from '@/lib/tour';
import { AlertsButton } from './AppSetup';
import { ComposeDemo } from './ComposeDemo';
import { ApproveDemo, Backdrop, ChatDemo, ResultsDemo, SendingDemo } from './LandingDemos';
import { ConnectGmailButton } from './SignInButton';
import { Button } from './ui';

interface Step {
  /** Who it starts to matter to. */
  from: TourKind;
  title: string;
  text: ReactNode;
  picture: ReactNode;
  action?: ReactNode;
}
const Framed = ({ children }: { children: ReactNode }) => (
  <div className="relative isolate flex h-full items-center overflow-hidden px-9 [&>:last-child]:rounded-2xl [&>:last-child]:shadow-[0_24px_60px_-12px_rgb(40_10_60/0.4)]"><Backdrop />{children}</div>
);
const Paper = ({ children }: { children: ReactNode }) => <div className="w-full bg-white p-7 text-[15px] leading-relaxed">{children}</div>;
const Rows = ({ head, rows }: { head: string; rows: [string, string][] }) => (
  <Framed><Paper><p className="pb-2 text-[15px] font-bold">{head}</p>{rows.map(([a, b]) => <p key={a} className="flex justify-between gap-4 border-t border-line py-2.5"><b className="truncate">{a}</b><span className="shrink-0 text-muted">{b}</span></p>)}</Paper></Framed>
);
const Key = ({ children }: { children: string }) => <kbd className="mx-0.5 rounded border border-line bg-wash px-1.5 font-sans text-[13px] text-ink">{children}</kbd>;

/** Logistics writes to its vendors by hand, and some of them can only be called. */
const VENDOR_STEPS: Step[] = [
  { from: 'organizer', title: 'Keep every vendor in one place', text: 'Contacts is split into Food, Swag and In-kind. Open a vendor to add their quote, which meal or item it is for, and for food, what they still have to send us. If Industry already has the company, SPARK tells you.', picture: <Rows head="Food" rows={[['Halal Shack', '$9.50 a meal'], ['Taco stand', 'waiting for a quote'], ['Bakery', 'Sunday breakfast']]} /> },
  { from: 'organizer', title: 'Email them, or note a call', text: 'Write the first email opens a message that is already started for food, swag or in-kind. Change what you like and send it yourself. No address? Press Called or Filled out form, and the team can see it.', picture: <Rows head="Reaching out" rows={[['Halal Shack', 'emailed'], ['Taco stand', 'called'], ['Snack brand', 'filled out form']]} /> },
];

function stepsFor(user: ShellUser, tour: TourKind, seen: TourKind | null, preview: boolean): Step[] {
  const list = (kinds: readonly Kind[]) => new Intl.ListFormat('en-US').format(kinds.map((k) => TEAM[k].name));
  const teams = list(user.teams);
  const led = list(user.leads);
  const first = user.name.split(' ')[0];
  const promoted = seen !== null;
  const vendorsOnly = !preview && user.teams.length === 1 && user.teams[0] === 'LOGISTICS';
  const steps: Step[] = [
    promoted
      ? { from: tour, title: tour === 'super' ? "You're a super admin now" : `You're a lead now`, text: 'Everything you had before is still there. Here is what you can do on top of it.', picture: <Framed><Paper><p className="text-[15px] font-bold">Admin panel</p>{['Approvals', 'Results', 'Template', 'Team'].map((p) => <p key={p} className="border-t border-line py-2.5 first-of-type:mt-2">{p}</p>)}</Paper></Framed> }
      : { from: 'organizer', title: first && !preview ? `Hi ${first}, this is SPARK` : 'This is SPARK', text: <>It&apos;s your Gmail with HackUTD&apos;s outreach built in. {!preview && teams && <>You&apos;re on {teams}. </>}You email {preview || user.teams.length !== 1 ? 'sponsors, professors or vendors' : { SPONSOR: 'sponsors', FACULTY: 'professors', LOGISTICS: 'vendors' }[user.teams[0]]} from your own address, and SPARK keeps track of who still needs an answer.</>, picture: <ComposeDemo small /> },
    {
      from: 'organizer', title: 'Connect your Gmail', text: 'Your contacts hear from you, not from a bot. SPARK needs your Gmail to send your emails and show the answers.',
      picture: <Rows head="Your inbox" rows={[['Dana Whitfield', 'Thursday works!'], ['Lena Ortiz', 'Can you send prices?'], ['Prof. Reyes', 'Shared with my class']]} />,
      action: preview ? null : user.gmailConnected ? <p className="text-sm font-medium text-[#1c7a4a]">Your Gmail is connected.</p> : <ConnectGmailButton />,
    },
    { from: 'organizer', title: 'Start with Needs you', text: 'It lists who wrote back, who has been quiet for five days, and who nobody has emailed yet. When the list is empty, you are done for the day.', picture: <Rows head="Needs you" rows={[['Northwind', 'wrote back'], ['Harborview', 'follow up'], ['Fernhill Labs', 'not emailed yet']]} /> },
    ...(vendorsOnly ? VENDOR_STEPS : [
    { from: 'organizer', title: 'Send first emails from the template', text: 'Pick your contacts, check each email with the details filled in, and send. If your team has approvals on, a lead reads them first. They go out one at a time from your Gmail, between 8am and 7pm.', picture: <div className="flex h-full items-center bg-ink px-10 text-white"><div className="w-full"><SendingDemo /></div></div> },
    ] satisfies Step[]),
    { from: 'organizer', title: 'Answer in your own words, or let AI start', text: 'Draft with AI writes a first version of a reply for you to fix. Follow-ups come from templates you can edit. You can attach files, add people in Cc, undo for 5 seconds after you press send, or use the arrow beside Send to pick a time.', picture: <Framed><Paper><p><b className="shine bg-clip-text text-transparent">AI draft</b> <b>to Dana</b></p><p className="mt-3">Hi Dana,</p><p className="mt-3">Thursday at 2 works great. And yes, sponsors can run a workshop on Saturday morning. Want me to hold a slot for you?</p><p className="mt-3">Thanks,<br />Priya</p><p className="mt-6 flex items-center gap-5"><b className="rounded-md bg-ink px-3.5 py-1.5 text-white">Send reply</b><span className="text-muted">Draft with AI</span></p></Paper></Framed> },
    { from: 'organizer', title: 'Ask your team next to the email', text: 'Type @ and a name in the team chat to bring someone in. They can read the conversation and add notes or files. The person you are emailing never sees it.', picture: <Framed><ChatDemo /></Framed> },
    { from: 'admin', title: 'Read first emails before they go', text: 'Requests from your team wait under Approvals. Open each email exactly as it will arrive, leave out the ones that are not ready, and approve the rest.', picture: <Framed><ApproveDemo /></Framed> },
    { from: 'admin', title: 'Bring in contacts and pick a POC', text: 'On Contacts, import a sheet and AI sorts out the columns. Then give each contact a POC, the organizer whose Gmail the email comes from. To move someone, tick them and pick another POC.', picture: <Rows head="Contacts" rows={[['Northwind', 'Priya'], ['Cobalt Bank', 'Marcus'], ['Atlas & Co', 'pick a POC']]} /> },
    vendorsOnly
      ? { from: 'admin', title: 'Set what each email starts from', text: 'Template holds a first email for food, one for swag and one for in-kind, plus the follow-ups they share. Nothing goes out by itself: whoever writes to a vendor starts from yours and can change it.', picture: <Rows head="Vendor templates" rows={[['Food', 'ask for a quote'], ['Swag', 'price and samples'], ['In-kind', 'products for students']]} /> }
      : { from: 'admin', title: 'Set the template and see what works', text: 'Template holds the first email, up to three follow-ups and any attachments. Try two versions, and Results shows which one gets more replies and whether the gap is big enough to trust.', picture: <Framed><div className="w-full overflow-hidden bg-white"><ResultsDemo /></div></Framed> },
    { from: 'admin', title: 'Invite your team', text: <>Add organizers on the Team page with their @acmutd.co address, then tell them to sign in. SPARK doesn&apos;t email the invite. {!preview && tour === 'admin' && led && <>You run {led}, so the other teams&apos; panels stay with their own leads.</>}</>, picture: <Rows head="Team" rows={[['Priya', 'Industry organizer'], ['Marcus', 'Industry organizer'], ['Ruth', 'Industry lead']]} /> },
    { from: 'super', title: 'You have every team, and the off switch', text: 'Switch between Marketing, Industry and Logistics at the top. On Results you can turn automatic emails off for everyone, and on again. Only super admins can do that, or make someone a lead. Writing and replying always work.', picture: <Rows head="Results" rows={[['Automatic emails', 'off'], ['Marketing', '12 waiting'], ['Industry', '4 waiting']]} /> },
    { from: 'super', title: 'See SPARK the way someone else does', text: 'Click your picture, then Dev mode, and pick a person. You see their menu, contacts and lists. You can look but not change anything, and their own Gmail stays private.', picture: <Rows head="Dev mode" rows={[['Priya', 'View'], ['Marcus', 'View'], ['Ruth', 'View']]} /> },
  ];
  if (!promoted) {
    steps.push({
      from: 'organizer', title: 'Turn on notifications', text: <>Hear about replies, tags and approvals without checking. A few keys help too: <Key>C</Key> writes an email, <Key>/</Key> searches your mail, and <Key>⌘K</Key> finds a contact.</>,
      picture: <Framed><Paper><p className="text-[15px] font-bold">Northwind wrote back</p><p>Happy to talk, are you free Thursday?</p><p className="mt-4 border-t border-line pt-4 text-[15px] font-bold">Marcus tagged you on Cobalt Bank</p><p>Didn&apos;t you intern here?</p></Paper></Framed>,
      action: preview ? null : <AlertsButton className="w-56 rounded-full border border-line px-4 py-1.5 text-sm" />,
    });
  }
  return steps.filter((s) => rank(s.from) <= rank(tour) && (rank(s.from) > rank(seen)));
}

const PLACE = 'spark.tour.step';
/** Connecting Gmail leaves the page, so the place is kept for coming back. */
const placeOf = (key: string) => {
  try {
    const [k, n] = (sessionStorage.getItem(PLACE) ?? '').split('|');
    return k === key ? Number(n) || 0 : 0;
  } catch {
    return 0;
  }
};
const keepPlace = (v: string) => {
  try {
    if (v) sessionStorage.setItem(PLACE, v);
    else sessionStorage.removeItem(PLACE);
  } catch {
    /* starts over instead */
  }
};

/** Closed in this window. Going back to a page kept from before must not open it again. */
let closed = false;
export const wasClosed = () => closed;

/** What SPARK does, a page at a time. `preview` shows another role's tour without buttons that act on you. */
export function Tour({ user, tour, seen = null, preview = false, onClose }: { user: ShellUser; tour: TourKind; seen?: TourKind | null; preview?: boolean; onClose: () => void }) {
  const steps = stepsFor(user, tour, seen, preview);
  const key = `${tour}-${seen ?? ''}`;
  const [at, setAt] = useState(0);
  const [back, setBack] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    box.current?.showModal();
    // Read here, not while rendering: the server doesn't know the place.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- once, on opening
    if (!preview) setAt(Math.min(placeOf(key), steps.length - 1));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on opening
  useEffect(() => title.current?.focus(), [at]);
  const go = (n: number) => {
    if (n < 0 || n >= steps.length) return;
    setBack(n < at);
    setAt(n);
    if (!preview) keepPlace(`${key}|${n}`);
  };
  const close = () => {
    if (!preview) {
      closed = true;
      keepPlace('');
      // If this fails the tour just opens once more next time.
      if (!user.viewed) void api('/api/me/tour', { body: { tour } }).catch(() => {});
    }
    onClose();
  };
  const step = steps[at];
  const last = at === steps.length - 1;
  return (
    <dialog
      ref={box}
      aria-labelledby="tour-title"
      onClose={close}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'ArrowRight') go(at + 1);
        if (e.key === 'ArrowLeft') go(at - 1);
      }}
      className="tour m-auto max-h-[calc(100dvh-2rem)] w-[min(62rem,calc(100vw-2rem))] overflow-hidden rounded-3xl bg-white p-0 text-ink shadow-[0_0_0_1px_rgb(0_0_0/0.05),0_40px_100px_-20px_rgb(60_20_60/0.35)]"
    >
      <div className="grid max-h-[calc(100dvh-2rem)] overflow-y-auto md:h-[35rem] md:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col p-7 md:order-1 md:p-10">
          <div className="flex items-center gap-4 text-sm text-muted">
            <div aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-[#ececea]"><div className="h-full origin-left rounded-full bg-scarlet transition-transform duration-500 ease-out motion-reduce:transition-none" style={{ transform: `scaleX(${(at + 1) / steps.length})` }} /></div>
            <p className="tabular-nums">{at + 1} of {steps.length}</p>
          </div>
          <div key={at} data-back={back || undefined} className="tour-step flex flex-1 flex-col md:justify-center">
            <h2 ref={title} id="tour-title" tabIndex={-1} className="landing-title mt-6 text-[2.25rem] text-balance md:mt-0 !outline-none">{step.title}</h2>
            <p className="mt-4 text-[16px] leading-relaxed text-[#4a4a50] text-pretty">{step.text}</p>
            {step.action && <div className="mt-6">{step.action}</div>}
          </div>
          <div className="mt-8 flex items-center gap-2">
            {!last && <button type="button" className="mr-auto text-sm text-muted hover:text-ink hover:underline" onClick={() => box.current?.close()}>Skip</button>}
            {at > 0 && <Button variant="secondary" className={last ? 'ml-auto' : ''} onClick={() => go(at - 1)}>Back</Button>}
            <Button onClick={() => (last ? box.current?.close() : go(at + 1))}>{last ? 'Start using SPARK' : 'Next'}</Button>
          </div>
        </div>
        <div aria-hidden className="m-3 ml-0 hidden overflow-hidden rounded-2xl bg-[#e6e6e4] md:order-2 md:block md:h-[33.5rem]">
          <div key={at} className="tour-picture h-full">{step.picture}</div>
        </div>
      </div>
    </dialog>
  );
}
