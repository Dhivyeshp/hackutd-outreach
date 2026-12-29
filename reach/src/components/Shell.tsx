'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useRef, useState, type ReactNode, useSyncExternalStore } from 'react';
import { CommandMenu, openSearch } from './CommandMenu';
import { AlertsButton, AlertsOffer, InstallButton } from './AppSetup';
import { Compose } from './Compose';
import { DevMode, stopViewing } from './DevMode';
import { KindBoundary, KindProvider, useInboxCount, useKind, useWaiting } from './KindContext';
import { Glyph, type Icon } from './Glyph';
import { LabelMenu, LabelPicker } from './GmailLabels';
import { useKeys } from './Mailbox';
import { SignatureBox } from './Signature';
import { SnoozePicker } from './Snooze';
import { Dot, TagPicker } from './Tags';
import { NoTeam } from './NoTeam';
import { Toast } from './Toast';
import { UpdateBar } from './UpdateBar';
import { useNews } from './useNews';
import { Tour, wasClosed } from './Tour';
import { TEAM, type Kind } from '@/lib/kind';
import { badge, checkAlerts, forgetBrowser, onOpen } from '@/lib/device';
import { loadTags, useTags } from '@/lib/tags';
import { checkUnread, useUnread } from '@/lib/mailbox';
import { COMPOSE_EVENT } from '@/lib/draft';
import { loadLater, useLater } from '@/lib/later';
import { loadMyLabels, useMyLabels } from '@/lib/my-labels';
import { loadSnoozed } from '@/lib/snoozed';
import { editSignature } from '@/lib/sign';
import { forgetDrafts, say } from '@/lib/outbox';
import { poll } from '@/lib/poll';
import type { ShellUser } from '@/lib/shell-user';
import { tourFor, type TourKind } from '@/lib/tour';

interface NavItem {
  href: string;
  label: string;
  icon: Icon;
  /** Press G, then this. */
  k: string;
}
/** Your own Gmail, with what SPARK wants from you right under the inbox. */
const MAIL: NavItem[] = [
  { href: '/', label: 'Inbox', k: 'I', icon: 'inbox' },
  { href: '/todo', label: 'Needs you', k: 'N', icon: 'todo' },
  { href: '/?box=starred', label: 'Starred', k: 'W', icon: 'star' },
  { href: '/?box=sent', label: 'Sent', k: 'S', icon: 'sent' },
  { href: '/?box=scheduled', label: 'Scheduled', k: 'L', icon: 'later' },
  { href: '/?box=drafts', label: 'Drafts', k: 'D', icon: 'draft' },
  { href: '/?box=all', label: 'All mail', k: 'M', icon: 'all' },
];
/** Behind More, like in Gmail. */
const MORE: NavItem[] = [
  { href: '/?box=snoozed', label: 'Snoozed', k: 'H', icon: 'snooze' },
  { href: '/?box=spam', label: 'Spam', k: 'X', icon: 'spam' },
  { href: '/?box=trash', label: 'Trash', k: 'Z', icon: 'trash' },
];
const OUTREACH: NavItem[] = [
  { href: '/contacts', label: 'Contacts', k: 'P', icon: 'people' },
  { href: '/activity', label: 'Tracking', k: 'E', icon: 'activity' },
];
const LEAD: NavItem[] = [
  { href: '/admin/approvals', label: 'Approvals', k: 'A', icon: 'approve' },
  { href: '/admin', label: 'Results', k: 'R', icon: 'results' },
  { href: '/admin/template', label: 'Template', k: 'T', icon: 'template' },
  { href: '/admin/organizers', label: 'Team', k: 'O', icon: 'team' },
];
const SLIM = 'spark.slim';
const TIGHT = '(max-width: 1100px)';
const isTight = () => matchMedia(TIGHT).matches;
const onResize = (run: () => void) => {
  const media = matchMedia(TIGHT);
  media.addEventListener('change', run);
  return () => media.removeEventListener('change', run);
};
/** Pages that fill the window and scroll inside: the inboxes, the sheet and the board. */
const FULL = new Set(['/', '/todo', '/activity', '/contacts', '/admin/approvals', '/review']);
/** Pages built around a wide table or two columns. */
const WIDE = new Set(['/admin/template', '/admin/organizers']);

export function Shell({ user, children }: { user: ShellUser; children: ReactNode }) {
  // Neither the page nor the counters around it are rendered, so nothing is loaded.
  if (!user.teams.length) return <>{user.viewed && <Viewing user={user} />}<NoTeam user={user} /></>;
  return (
    <KindProvider user={user}>
      <Frame>{children}</Frame>
    </KindProvider>
  );
}

/** Always on screen while a super admin looks at SPARK as someone else. */
function Viewing({ user }: { user: ShellUser }) {
  return (
    <div role="status" className="flex shrink-0 items-center justify-center gap-4 bg-ink px-4 py-2 text-sm text-white">
      <span className="min-w-0 truncate">Viewing as <b>{user.name || user.email}</b>. Nothing you click is saved.</span>
      <button type="button" className="shrink-0 rounded-full bg-white px-3.5 py-0.5 font-medium text-ink hover:bg-[#ffd9e6]" onClick={() => void stopViewing().catch((e: Error) => say(e.message, { tone: 'red' }))}>Stop viewing</button>
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { kind, setKind, user } = useKind();
  const pathname = usePathname();
  const params = useSearchParams();
  const isLead = user.leads.includes(kind);
  /** The admin panel is about one team at a time: the one showing, or theirs if they don't lead that one. */
  const panelKind = isLead ? kind : user.leads[0];
  const leadPages = panelKind ? LEAD : [];
  // The server refuses the data either way; this is so the page says why instead of showing errors.
  const offLimits = user.viewed && (pathname === '/' || pathname.startsWith('/mail/') || pathname.startsWith('/shared/') || pathname.startsWith('/tags/')) ? `This is ${user.name || user.email}'s own Gmail, so it stays private. The rest of the menu works.` :
    pathname.startsWith('/admin') && !isLead ? `You're not a lead of ${TEAM[kind].name}, so there is nothing to manage here. Switch to your own team.` : null;
  const waiting = useWaiting(user.leads.length > 0);
  // Import lives under Contacts, review and conversations under Inbox.
  const onContact = pathname.startsWith('/c/');
  const onThread = onContact || pathname.startsWith('/mail/') || pathname.startsWith('/shared/');
  const onMail = pathname.startsWith('/mail/') || pathname.startsWith('/shared/') || pathname.startsWith('/tags/');
  const search = pathname === '/' ? (params.get('q') ?? '') : '';
  const folder = params.get('box');
  const label = pathname === '/' && !search ? params.get('label') : null;
  const current = pathname === '/admin/import' ? '/contacts' : pathname === '/review' || onContact ? '/todo' : pathname === '/' ? (search ? '' : label ? `/?label=${label}` : folder && folder !== 'inbox' ? `/?box=${folder}` : '/') : pathname;
  /** Your own Gmail isn't split by team, so the team switch has nothing to change here. */
  const ownMail = pathname === '/' || onMail;
  const hasTeam = user.teams.length > 0;
  const unread = useUnread();
  useEffect(() => {
    if (!hasTeam || user.viewed) return;
    void checkUnread();
    const tags = () => loadTags().catch(() => {});
    void tags();
    void loadLater();
    void loadSnoozed();
    const labels = () => (user.gmailConnected ? loadMyLabels().catch(() => {}) : Promise.resolve());
    void labels();
    const stops = [poll(checkUnread, 120_000), poll(tags, 60_000), poll(labels, 600_000)];
    return () => stops.forEach((stop) => stop());
  }, [hasTeam, user.viewed, user.gmailConnected]);
  const labelName = useMyLabels()?.find((l) => l.id === label)?.name;
  const tags = useTags()?.labels ?? [];
  const later = useLater().list?.length ?? 0;
  const inbox = useInboxCount();
  useEffect(() => void checkAlerts(), []);
  useNews(user.news);
  useEffect(() => badge(inbox), [inbox]);
  const router = useRouter();
  useEffect(() => onOpen((url) => router.push(url)), [router]);
  const [more, setMore] = useState(false);
  const [composing, setComposing] = useState(false);
  // A new one when another email takes over the window.
  const [windowNo, setWindowNo] = useState(0);
  useEffect(() => {
    const open = () => {
      setWindowNo((n) => n + 1);
      setComposing(true);
    };
    window.addEventListener(COMPOSE_EVENT, open);
    return () => window.removeEventListener(COMPOSE_EVENT, open);
  }, []);
  const [dev, setDev] = useState(false);
  const [tour, setTour] = useState<{ tour: TourKind; seen?: TourKind | null; preview?: boolean } | null>(() => (wasClosed() ? null : user.welcome));
  const showTour = () => {
    drawer.current?.close();
    setTour({ tour: tourFor({ role: user.isAdmin ? 'ADMIN' : 'ORGANIZER', leads: user.leads }) });
  };
  const [slim, setSlim] = useState(false);
  useEffect(() => {
    try {
      setSlim(localStorage.getItem(SLIM) === '1');
    } catch {
      /* stays wide */
    }
  }, []);
  // With an email open in a small window, the menu makes room for the team chat.
  const tight = useSyncExternalStore(onResize, isTight, () => false);
  const small = slim || (tight && onThread);
  const turnSlim = () => {
    setSlim(!slim);
    try {
      localStorage.setItem(SLIM, slim ? '0' : '1');
    } catch {
      /* only until reload */
    }
  };
  const find = useRef<HTMLInputElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const compose = () => {
    drawer.current?.close();
    setComposing(true);
  };
  useKeys({ c: composing ? undefined : compose, '/': () => (find.current?.offsetParent ? find.current.focus() : openSearch()) });

  // G then a letter goes to a page. Caught first, so the letter doesn't also do what it does on this screen.
  const pages = [...MAIL, ...MORE, ...OUTREACH, ...leadPages];
  const goTo = useRef<(k: string) => boolean>(() => false);
  useEffect(() => {
    goTo.current = (k) => {
      const page = pages.find((p) => p.k.toLowerCase() === k);
      if (page && page.href.startsWith('/admin')) setKind(panelKind);
      if (page) router.push(page.href);
      return !!page;
    };
  });
  useEffect(() => {
    let since = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, dialog, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      const waitingForLetter = Date.now() - since < 1200;
      since = 0;
      if (waitingForLetter && goTo.current(k)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else if (k === 'g') since = Date.now();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const full = (FULL.has(pathname) || onContact || onMail) && !offLimits;
  const body = (
    <KindBoundary keep={pathname === '/admin/import'}>
      {offLimits ? <p className="text-sm">{offLimits}</p> : children}
    </KindBoundary>
  );

  // One contact belongs to one team, so switching leaves it for that team's inbox.
  const pickTeam = (k: Kind) => {
    setKind(k);
    if (onContact) router.push('/todo');
  };
  // With three teams, each press goes to the next one.
  const otherTeam = user.leads[(user.leads.indexOf(panelKind) + 1) % user.leads.length];
  const elsewhere = user.leads.filter((k) => k !== panelKind && waiting[k] > 0);
  const link = (item: NavItem, small: boolean, first?: () => void) => {
    const on = current === item.href;
    const n = item.href === '/' ? unread : item.href === '/todo' ? inbox : item.href === '/?box=scheduled' ? later : item.href === '/admin/approvals' ? waiting[panelKind] : 0;
    return (
      <Link key={item.href} href={item.href} onClick={() => { first?.(); drawer.current?.close(); }} aria-current={on ? 'page' : undefined} aria-label={small ? item.label : undefined} title={`${item.label} (G then ${item.k})`} className={`flex items-center rounded-full text-ink ${small ? 'mx-auto mb-1 h-9 w-12 justify-center' : 'mb-0.5 h-9 gap-4 px-4'} ${on ? 'bg-[#ffd9e6] font-bold' : 'hover:bg-black/[0.06]'}`}>
        <span className="relative grid">
          <Glyph name={item.icon} />
          {small && n > 0 && <span aria-hidden className={`absolute -right-0.5 -top-0.5 size-[7px] rounded-full bg-scarlet ring-[1.5px] ${on ? 'ring-[#ffd9e6]' : 'ring-[#f6f8fc]'}`} />}
        </span>
        {!small && <span className={`truncate ${n > 0 ? 'font-bold' : ''}`}>{item.label}</span>}
        {n > 0 && !small && <span className={`ml-auto text-xs tabular-nums ${on ? 'font-bold' : ''}`} aria-label={`${n} waiting`}>{n.toLocaleString()}</span>}
      </Link>
    );
  };
  const inMore = MORE.some((i) => i.href === current);
  const nav = (small: boolean) => (
    <nav aria-label="Main" className={small ? '' : 'px-2'}>
      {MAIL.map((i) => link(i, small))}
      {!small && !inMore && <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="mb-0.5 flex h-9 w-full items-center gap-4 rounded-full px-4 hover:bg-black/[0.06]"><span className={more ? 'rotate-180' : ''}><Glyph name="more" /></span>{more ? 'Less' : 'More'}</button>}
      {((more && !small) || inMore) && MORE.map((i) => link(i, small))}
      {small ? <hr className="mx-4 my-3 border-black/10" /> : <p className="pb-1.5 pl-4 pt-5 text-[13px] font-medium">Outreach</p>}
      {OUTREACH.map((i) => link(i, small))}
      {tags.length > 0 && !small && <p className="pb-1.5 pl-4 pt-5 text-[13px] font-medium">Tags</p>}
      {!small && tags.map((t) => (
        <Link key={t.id} href={`/tags/${t.id}`} onClick={() => drawer.current?.close()} aria-current={current === `/tags/${t.id}` ? 'page' : undefined} className={`mb-0.5 flex h-9 items-center gap-4 rounded-full pl-5 pr-4 ${current === `/tags/${t.id}` ? 'bg-[#ffd9e6] font-bold' : 'hover:bg-black/[0.06]'}`}><Dot color={t.color} /><span className="ml-1 truncate">{t.name}</span></Link>
      ))}
      {!small && <LabelMenu current={current} go={() => drawer.current?.close()} />}
      {leadPages.length > 0 && (small ? <hr className="mx-4 my-3 border-black/10" /> : (
        <div className="flex items-baseline justify-between gap-2 pb-1.5 pl-4 pr-4 pt-5 text-[13px]">
          <p className="font-medium">Admin panel</p>
          {user.leads.length > 1 ? (
            <button type="button" aria-label={`Showing ${TEAM[panelKind].name}. Switch to ${TEAM[otherTeam].name}`} title={`Switch to ${TEAM[otherTeam].name}`} onClick={() => pickTeam(otherTeam)} className="flex items-center gap-1 text-muted hover:text-ink">{TEAM[panelKind].name}<span aria-hidden className="text-[11px]">⇄</span>{elsewhere.length > 0 && <span role="img" aria-label={elsewhere.map((k) => `${waiting[k]} to approve in ${TEAM[k].name}`).join(', ')} className="size-[7px] rounded-full bg-scarlet" />}</button>
          ) : (
            <span className="text-muted">{TEAM[panelKind].name}</span>
          )}
        </div>
      ))}
      {leadPages.map((i) => link(i, small, () => setKind(panelKind)))}
    </nav>
  );
  const teams = user.teams.length > 1 && (
    <div role="group" aria-label="Team" className="flex rounded-full bg-black/[0.07] p-0.5 text-sm">
      {user.teams.map((k) => (
        <button key={k} type="button" aria-pressed={kind === k} title={TEAM[k].does} onClick={() => pickTeam(k)} className={`flex-1 rounded-full px-3.5 py-1 ${kind === k ? 'bg-white font-bold shadow-sm' : 'text-[#555] hover:text-ink'}`}>
          {TEAM[k].name}
          {kind !== k && waiting[k] > 0 && <span className="ml-1.5 text-xs font-bold text-ink" aria-label={`${waiting[k]} to approve`}>{waiting[k]}</span>}
        </button>
      ))}
    </div>
  );
  const leave = async () => {
    forgetDrafts();
    badge(0);
    await forgetBrowser().catch(() => {});
    void signOut({ callbackUrl: '/' });
  };
  const item = 'w-full rounded-full px-4 py-1.5 text-left hover:bg-black/[0.06]';
  const settings = (
    <>
      <button type="button" className={item} onClick={showTour}>Show me around</button>
      {!user.viewed && <button type="button" className={item} onClick={() => { drawer.current?.close(); editSignature(); }}>Signature</button>}
      {user.isAdmin && !user.viewed && <button type="button" className={item} onClick={() => { drawer.current?.close(); setDev(true); }}>Dev mode</button>}
      <InstallButton className="w-full rounded-full px-4 py-1.5 text-left hover:bg-black/[0.06]" />
      <AlertsButton className="w-full rounded-full px-4 py-1.5 text-left hover:bg-black/[0.06]" />
    </>
  );
  const logo = <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={105} height={30} className="shrink-0" />; // eslint-disable-line @next/next/no-img-element -- a small static SVG

  return (
    <div className="flex h-dvh flex-col bg-[#f6f8fc]">
      <UpdateBar />
      {user.viewed && <Viewing user={user} />}
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2 md:hidden">
        <button type="button" aria-label="Menu" className="p-1.5" onClick={() => drawer.current?.showModal()}><Glyph name="menu" /></button>
        <span className="min-w-0 truncate font-bold">{search ? 'Search' : label ? (labelName ?? 'Label') : ([...MAIL, ...MORE, ...OUTREACH, ...LEAD].find((i) => i.href === current)?.label ?? tags.find((t) => current === `/tags/${t.id}`)?.name ?? 'Email')}</span>
        <button type="button" className="ml-auto p-1.5" aria-label="Search" onClick={openSearch}><Glyph name="search" /></button>
        <button type="button" className="p-1.5" aria-label="New email" onClick={compose}><Glyph name="write" /></button>
      </header>
      <header className="hidden h-16 shrink-0 items-center gap-4 pl-4 pr-4 md:flex">
        <div className={`flex shrink-0 items-center gap-3 ${slim ? '' : 'lg:w-56'}`}>
          <button type="button" aria-label="Main menu" aria-expanded={!small} title="Main menu" onClick={turnSlim} className="grid size-10 place-items-center rounded-full text-[#55555c] hover:bg-black/[0.06]"><Glyph name="menu" /></button>
          {logo}
        </div>
        <form
          role="search"
          className="relative max-w-[720px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            const q = find.current?.value.trim();
            router.push(q ? `/?${new URLSearchParams({ q })}` : '/');
            find.current?.blur();
          }}
        >
          <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#55555c]"><Glyph name="search" /></span>
          <input key={search} ref={find} defaultValue={search} type="search" aria-label="Search mail" placeholder="Search mail" autoComplete="off" onKeyDown={(e) => e.key === 'Escape' && e.currentTarget.blur()} className="h-12 w-full rounded-full bg-[#e9eef6] pl-12 pr-44 text-[15px] !outline-none placeholder:text-[#5c5f66] focus:bg-white focus:shadow-[0_1px_4px_rgb(0_0_0/0.28)]" />
          <button type="button" onClick={openSearch} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs text-[#55555c] hover:bg-black/[0.06] hover:text-ink">Find a contact <kbd className="font-sans">⌘K</kbd></button>
        </form>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          {!ownMail && teams}
          <details className="group relative" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && e.currentTarget.removeAttribute('open')}>
            <summary aria-label="Account" title={user.email} className="relative grid size-9 cursor-pointer list-none place-items-center rounded-full bg-ink text-sm font-medium text-white [&::-webkit-details-marker]:hidden">
              {(user.name || user.email)[0]?.toUpperCase()}
              {/* Over the initial, which shows through when there is no picture. */}
              {!user.viewed && <span aria-hidden className="absolute inset-0 rounded-full bg-[url(/api/me/picture)] bg-cover bg-center" />}
            </summary>
            <div tabIndex={-1} className="absolute right-0 top-11 z-40 w-72 rounded-2xl bg-white p-3 text-sm shadow-[0_4px_24px_rgb(0_0_0/0.2)]">
              <p className="px-4 pb-3 pt-2"><b className="block truncate font-bold">{user.name || user.email}</b>{user.name && <span className="block truncate text-muted">{user.email}</span>}</p>
              {settings}
              {!user.viewed && <button type="button" onClick={leave} className={item}>Sign out</button>}
            </div>
          </details>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 md:pb-3 md:pr-3">
        <div className={`hidden shrink-0 flex-col overflow-y-auto pb-4 text-sm md:flex ${small ? 'w-[72px]' : 'w-60'}`}>
          <button type="button" aria-label="New email" title="New email (C)" onClick={compose} className={`mt-1 flex shrink-0 items-center rounded-2xl bg-[#ffc7da] font-medium transition-shadow hover:shadow-[0_2px_6px_rgb(0_0_0/0.22)] ${small ? 'mx-auto mb-3 size-12 justify-center' : 'mb-3 ml-2 h-12 gap-4 self-start pl-4 pr-6'}`}><Glyph name="write" />{!small && 'Compose'}</button>
          {nav(small)}
        </div>
        <dialog ref={drawer} aria-label="Menu" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="drawer m-0 h-dvh max-h-none w-72 bg-[#f6f8fc] p-0 text-ink shadow-2xl backdrop:bg-black/20">
          <div className="flex h-full flex-col overflow-y-auto pb-4 text-sm">
            <div className="p-5">{logo}</div>
            {nav(false)}
            <div className="mt-auto space-y-2 px-3 pt-6">
              {teams}
              {settings}
              <div className="flex items-baseline justify-between gap-3 px-4"><span className="truncate" title={user.email}>{user.name || user.email}</span>{!user.viewed && <button type="button" onClick={leave} className="shrink-0 text-[#555] hover:text-ink hover:underline">Sign out</button>}</div>
            </div>
          </div>
        </dialog>
        {full ? (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white md:rounded-2xl">{(pathname === '/' || pathname === '/todo') && <AlertsOffer />}{body}</main>
        ) : (
          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-white px-4 py-6 md:rounded-2xl md:px-8">
            <div className={`page-in ${WIDE.has(pathname) ? 'max-w-[1600px]' : 'max-w-5xl'}`}>{body}</div>
          </main>
        )}
      </div>
      <CommandMenu pages={pages} />
      {composing && <Compose key={windowNo} team={ownMail && teams} reopen={() => setComposing(true)} onClose={() => setComposing(false)} />}
      {dev && <DevMode onClose={() => setDev(false)} onTour={(t) => { setDev(false); setTour({ tour: t, preview: true }); }} />}
      {tour && <Tour key={`${tour.tour}-${tour.preview}`} user={user} {...tour} onClose={() => setTour(null)} />}
      <SignatureBox />
      <TagPicker />
      <LabelPicker />
      <SnoozePicker />
      <Toast />
    </div>
  );
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-bold leading-none">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
