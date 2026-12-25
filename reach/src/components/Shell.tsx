'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CommandMenu, openSearch } from './CommandMenu';
import { AlertsButton, AlertsOffer, InstallButton } from './AppSetup';
import { Compose } from './Compose';
import { KindBoundary, KindProvider, useInboxCount, useKind, useWaiting } from './KindContext';
import { useKeys } from './Mailbox';
import { NoTeam } from './NoTeam';
import { Toast } from './Toast';
import { TEAM, type Kind } from '@/lib/kind';
import { badge, checkAlerts, forgetBrowser, onOpen } from '@/lib/device';
import { forgetDrafts } from '@/lib/outbox';
import type { ShellUser } from '@/lib/shell-user';

type Icon = 'inbox' | 'sent' | 'people' | 'approve' | 'results' | 'template' | 'team' | 'write' | 'search' | 'menu';
interface NavItem {
  href: string;
  label: string;
  icon: Icon;
  /** Press G, then this. */
  k: string;
}
const EVERYONE: NavItem[] = [
  { href: '/', label: 'Inbox', k: 'I', icon: 'inbox' },
  { href: '/activity', label: 'Sent', k: 'S', icon: 'sent' },
  { href: '/contacts', label: 'Contacts', k: 'P', icon: 'people' },
];
const LEAD: NavItem[] = [
  { href: '/admin/approvals', label: 'Approvals', k: 'A', icon: 'approve' },
  { href: '/admin', label: 'Results', k: 'R', icon: 'results' },
  { href: '/admin/template', label: 'Template', k: 'T', icon: 'template' },
  { href: '/admin/organizers', label: 'Team', k: 'O', icon: 'team' },
];
/** Pages that fill the window and scroll inside: the inboxes, the sheet and the board. */
const FULL = new Set(['/', '/activity', '/contacts', '/admin/approvals', '/review']);
/** Pages built around a wide table or two columns. */
const WIDE = new Set(['/admin/template', '/admin/organizers']);

export function Shell({ user, children }: { user: ShellUser; children: ReactNode }) {
  // Neither the page nor the counters around it are rendered, so nothing is loaded.
  if (!user.teams.length) return <NoTeam user={user} />;
  return (
    <KindProvider user={user}>
      <Frame>{children}</Frame>
    </KindProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { kind, setKind, user } = useKind();
  const pathname = usePathname();
  const isLead = user.leads.includes(kind);
  const leadPages = isLead ? LEAD.filter((i) => user.isAdmin || i.href !== '/admin/organizers') : [];
  // The server refuses the data either way; this is so the page says why instead of showing errors.
  const offLimits =
    pathname === '/admin/organizers' && !user.isAdmin
      ? 'Only admins can manage the team. Ask one to invite someone or change a role.'
      : pathname.startsWith('/admin') && !isLead
        ? `You don't lead ${TEAM[kind].name}, so there is nothing to manage here. Switch to your own team.`
        : null;
  const waiting = useWaiting(user.leads.length > 0);
  // Import lives under Contacts, review and conversations under Inbox.
  const onContact = pathname.startsWith('/c/');
  const current = pathname === '/admin/import' ? '/contacts' : pathname === '/review' || onContact ? '/' : pathname;
  const inbox = useInboxCount();
  const menuCount = waiting.FACULTY + waiting.SPONSOR;
  useEffect(() => void checkAlerts(), []);
  useEffect(() => badge(inbox), [inbox]);
  const router = useRouter();
  useEffect(() => onOpen((url) => router.push(url)), [router]);
  const [composing, setComposing] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const compose = () => {
    drawer.current?.close();
    setComposing(true);
  };
  useKeys({ c: composing ? undefined : compose, '/': openSearch });

  // G then a letter goes to a page. Caught first, so the letter doesn't also do what it does on this screen.
  const pages = [...EVERYONE, ...leadPages];
  const goTo = useRef<(k: string) => boolean>(() => false);
  useEffect(() => {
    goTo.current = (k) => {
      const page = pages.find((p) => p.k.toLowerCase() === k);
      if (page) router.push(page.href);
      return !!page;
    };
  });
  useEffect(() => {
    let since = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, dialog')) return;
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

  const full = (FULL.has(pathname) || onContact) && !offLimits;
  const body = (
    <KindBoundary keep={pathname === '/admin/import'}>
      {offLimits ? <p className="text-sm">{offLimits}</p> : children}
    </KindBoundary>
  );

  // One contact belongs to one team, so switching leaves it for the other team's inbox.
  const pickTeam = (k: Kind) => {
    setKind(k);
    if (onContact) router.push('/');
  };
  const link = (item: NavItem) => {
    const n = item.href === '/' ? inbox : item.href === '/admin/approvals' ? waiting[kind] : 0;
    return (
      <Link key={item.href} href={item.href} onClick={() => drawer.current?.close()} aria-current={current === item.href ? 'page' : undefined} className={`flex items-center gap-3 rounded-[6px] px-3 py-1.5 ${current === item.href ? 'bg-black/[0.06] font-bold' : 'hover:bg-black/[0.04]'}`}>
        <Glyph name={item.icon} />
        {item.label}
        {n > 0 && <span className="text-xs tabular-nums text-muted" aria-label={`${n} waiting`}>{n}</span>}
        <Kbd>G {item.k}</Kbd>
      </Link>
    );
  };
  const side = (
    <div className="flex h-full flex-col overflow-y-auto px-3 pb-4 text-sm">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
      <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={98} height={28} className={`mx-3 mb-5 mt-5 shrink-0 self-start`} />
      <nav aria-label="Main" className="space-y-0.5">
        {EVERYONE.map(link)}
        {leadPages.length > 0 && <p className="px-3 pb-1 pt-5 text-xs text-muted">Leading {TEAM[kind].name}</p>}
        {leadPages.map(link)}
      </nav>
      <div className="mt-auto space-y-3 pt-6 text-sm">
        <div className="space-y-0.5">
          <InstallButton className="w-full rounded-[6px] px-3 py-1.5 text-left hover:bg-black/[0.04]" />
          <AlertsButton className="w-full rounded-[6px] px-3 py-1.5 text-left hover:bg-black/[0.04]" />
        </div>
        {user.teams.length > 1 && (
          <div role="group" aria-label="Team" className="grid grid-cols-2 rounded-[6px] bg-black/[0.07] p-0.5">
            {user.teams.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                title={TEAM[k].does}
                onClick={() => pickTeam(k)}
                className={`rounded-[5px] py-1 ${kind === k ? 'bg-white font-bold shadow-sm' : 'text-[#555] hover:text-ink'}`}
              >
                {TEAM[k].name}
                {kind !== k && waiting[k] > 0 && <span className="ml-1.5 text-xs font-bold text-ink" aria-label={`${waiting[k]} to approve`}>{waiting[k]}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-baseline justify-between gap-3 px-3">
          <span className="truncate" title={user.email}>{user.name || user.email}</span>
          <button type="button" onClick={async () => { forgetDrafts(); badge(0); await forgetBrowser().catch(() => {}); void signOut({ callbackUrl: '/' }); }} className="shrink-0 text-[#555] hover:text-ink hover:underline">Sign out</button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col">
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2 md:hidden">
          <button type="button" aria-label="Menu" className="p-1.5" onClick={() => drawer.current?.showModal()}><Glyph name="menu" /></button>
          <span className="font-bold">{[...EVERYONE, ...LEAD].find((i) => i.href === current)?.label}</span>
          <button type="button" className="ml-auto p-1.5" aria-label="Search" onClick={openSearch}><Glyph name="search" /></button>
          <button type="button" className="p-1.5" aria-label="New email" onClick={compose}><Glyph name="write" /></button>
        </header>
        {/* All that stays on screen: the menu, search, a new email, and which team's mail this is. */}
        <div className="hidden w-14 shrink-0 flex-col items-center gap-1 py-3.5 md:flex">
          <RailButton label={menuCount ? `Menu, ${menuCount} to approve` : 'Menu'} icon="menu" dot={menuCount > 0} onClick={() => drawer.current?.showModal()} />
          <RailButton label="New email" hint="C" icon="write" onClick={compose} />
          <RailButton label="Search" hint="⌘K" icon="search" onClick={openSearch} />
          {user.teams.length > 1 && (
            <div role="group" aria-label="Team" className="mt-auto space-y-1.5">
              {user.teams.map((k) => (
                <button key={k} type="button" aria-label={TEAM[k].name} aria-pressed={kind === k} title={`${TEAM[k].name}, ${TEAM[k].does.toLowerCase()}`} onClick={() => pickTeam(k)} className={`flex size-8 items-center justify-center rounded-[8px] text-xs font-bold ${kind === k ? 'bg-ink text-white' : 'bg-black/[0.06] text-muted hover:text-ink'}`}>
                  {TEAM[k].name[0]}
                </button>
              ))}
            </div>
          )}
        </div>
        <dialog ref={drawer} aria-label="Menu" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="drawer m-0 h-dvh max-h-none w-64 bg-white p-0 text-ink shadow-2xl backdrop:bg-black/20">{side}</dialog>
        {full ? (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">{pathname === '/' && <AlertsOffer />}{body}</main>
        ) : (
          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-6 md:px-8">
            <div className={`page-in ${WIDE.has(pathname) ? 'max-w-[1600px]' : 'max-w-5xl'}`}>{body}</div>
          </main>
        )}
      </div>
      <CommandMenu pages={pages} />
      {composing && <Compose key={kind} onClose={() => setComposing(false)} />}
      <Toast />
    </div>
  );
}

function RailButton({ label, hint, icon, dot, onClick }: { label: string; hint?: string; icon: Icon; dot?: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={hint ? `${label} (${hint})` : label} onClick={onClick} className="relative flex size-9 items-center justify-center rounded-[8px] text-[#55555c] hover:bg-black/[0.05] hover:text-ink">
      <Glyph name={icon} />
      {dot && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-scarlet ring-2 ring-white" />}
    </button>
  );
}

const Kbd = ({ children }: { children: ReactNode }) => <kbd aria-hidden className="ml-auto hidden font-sans text-[11px] text-muted md:inline">{children}</kbd>;

const PATHS: Record<Icon, string> = {
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6z',
  sent: 'M21 3 3 10.5l7 3 3 7.5zM21 3 10 13.5',
  people: 'M4 4h16v16H4zM4 9.5h16M4 14.5h16M10 9.5V20',
  approve: 'M4 12.5 9.5 18 20 6.5',
  results: 'M5 20v-7M12 20V4M19 20v-11',
  template: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6M18 14.8c2.2.8 3.5 2.6 3.5 5.2',
  write: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 21 21',
  menu: 'M3 6h18M3 12h18M3 18h18',
};
export const Glyph = ({ name }: { name: Icon }) => (
  <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" className="shrink-0"><path d={PATHS[name]} /></svg>
);

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-bold leading-none">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
