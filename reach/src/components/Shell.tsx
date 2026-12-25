'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CommandMenu, openSearch } from './CommandMenu';
import { Compose } from './Compose';
import { KindBoundary, KindProvider, useInboxCount, useKind, useWaiting } from './KindContext';
import { useKeys } from './Mailbox';
import { Toast } from './Toast';
import { TEAM } from '@/lib/kind';
import { forgetDrafts } from '@/lib/outbox';
import type { ShellUser } from '@/lib/shell-user';

type Icon = 'inbox' | 'sent' | 'people' | 'approve' | 'results' | 'template' | 'team' | 'write' | 'search' | 'menu';
interface NavItem {
  href: string;
  label: string;
  icon: Icon;
}
const EVERYONE: NavItem[] = [
  { href: '/', label: 'Inbox', icon: 'inbox' },
  { href: '/activity', label: 'Sent', icon: 'sent' },
  { href: '/contacts', label: 'Contacts', icon: 'people' },
];
const LEAD: NavItem[] = [
  { href: '/admin/approvals', label: 'Approvals', icon: 'approve' },
  { href: '/admin', label: 'Results', icon: 'results' },
  { href: '/admin/template', label: 'Template', icon: 'template' },
  { href: '/admin/organizers', label: 'Team', icon: 'team' },
];
/** Pages that fill the window and scroll inside: the inboxes, the sheet and the board. */
const FULL = new Set(['/', '/activity', '/contacts', '/admin/approvals', '/review']);
/** Pages built around a wide table or two columns. */
const WIDE = new Set(['/admin/template', '/admin/organizers']);

/** Every page brings its own Shell, so this keeps the opening animation to real page loads, not every click. */
let opened = false;

export function Shell({ user, children }: { user: ShellUser; children: ReactNode }) {
  return (
    <KindProvider user={user}>
      <Frame>{children}</Frame>
    </KindProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { kind, setKind, user } = useKind();
  const pathname = usePathname();
  const [opening] = useState(() => !opened);
  useEffect(() => {
    opened = true;
  }, []);
  const isLead = user.leads.includes(kind);
  const leadPages = isLead ? LEAD.filter((i) => user.isAdmin || i.href !== '/admin/organizers') : [];
  // The server refuses the data either way; this is so the page says why instead of showing errors.
  const offLimits =
    pathname === '/admin/organizers' && !user.isAdmin
      ? 'Only admins can manage the team. Ask one to invite someone or change a role.'
      : pathname.startsWith('/admin') && !isLead
        ? `You don't lead ${TEAM[kind].name}, so there is nothing to manage here. Pick your own team's tab.`
        : null;
  const waiting = useWaiting(user.leads.length > 0);
  const toApprove = waiting.FACULTY + waiting.SPONSOR;
  // Import lives under Contacts, review and conversations under Inbox.
  const onContact = pathname.startsWith('/c/');
  const current = pathname === '/admin/import' ? '/contacts' : pathname === '/review' || onContact ? '/' : pathname;
  const inbox = useInboxCount();
  const router = useRouter();
  const [composing, setComposing] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const compose = () => {
    drawer.current?.close();
    setComposing(true);
  };
  useKeys({ c: composing ? undefined : compose, '/': openSearch });

  const full = (FULL.has(pathname) || onContact) && !offLimits;
  const body = (
    <KindBoundary keep={pathname === '/admin/import'}>
      {offLimits ? <p className="text-sm">{offLimits}</p> : children}
    </KindBoundary>
  );

  const link = (item: NavItem) => {
    const n = item.href === '/' ? inbox : item.href === '/admin/approvals' ? waiting[kind] : 0;
    return (
      <Link key={item.href} href={item.href} onClick={() => drawer.current?.close()} aria-current={current === item.href ? 'page' : undefined} className={`flex items-center gap-3 rounded-[6px] px-3 py-1.5 ${current === item.href ? 'bg-[#ffdce9] font-bold' : 'hover:bg-black/5'}`}>
        <Glyph name={item.icon} />
        {item.label}
        {n > 0 && <span className="ml-auto text-xs font-bold tabular-nums" aria-label={`${n} waiting`}>{n}</span>}
      </Link>
    );
  };
  const side = (
    <div className="flex h-full flex-col overflow-y-auto px-3 pb-3 text-[15px]">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
      <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={98} height={28} className={`mx-3 mb-4 mt-4 shrink-0 self-start ${opening ? 'comet' : ''}`} />
      <button type="button" onClick={compose} className="flex h-11 shrink-0 items-center gap-3 rounded-[6px] bg-ink px-3 font-bold text-white transition hover:bg-[#3a3a3a] active:scale-[0.98]">
        <Glyph name="write" /> New email <Kbd dark>C</Kbd>
      </button>
      <button type="button" onClick={() => { drawer.current?.close(); openSearch(); }} className="mt-2 flex shrink-0 items-center gap-3 rounded-[6px] px-3 py-1.5 hover:bg-black/5">
        <Glyph name="search" /> Search <Kbd>⌘K</Kbd>
      </button>
      <nav aria-label="Main" className="mt-3 space-y-0.5">
        {EVERYONE.map(link)}
        {leadPages.length > 0 && <p className="px-3 pb-1 pt-5 text-sm text-muted">Leading {TEAM[kind].name}</p>}
        {leadPages.map(link)}
      </nav>
      <div className="mt-auto space-y-3 pt-6 text-sm">
        {user.teams.length > 1 && (
          <div role="group" aria-label="Team" className="grid grid-cols-2 rounded-[6px] bg-black/[0.07] p-0.5">
            {user.teams.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={kind === k}
                title={TEAM[k].does}
                // One contact belongs to one team, so switching leaves it for the other team's inbox.
                onClick={() => { setKind(k); if (onContact) router.push('/'); }}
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
          <button type="button" onClick={() => { forgetDrafts(); void signOut({ callbackUrl: '/' }); }} className="shrink-0 text-[#555] hover:text-ink hover:underline">Sign out</button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh flex-col">
      <div aria-hidden className={`h-[3px] shrink-0 bg-brand ${opening ? 'sweep' : ''}`} />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2 md:hidden">
          <button type="button" aria-label="Menu" className="p-1.5" onClick={() => drawer.current?.showModal()}><Glyph name="menu" /></button>
          <span className="font-bold">{[...EVERYONE, ...LEAD].find((i) => i.href === current)?.label}</span>
          <button type="button" className="ml-auto p-1.5" aria-label="Search" onClick={openSearch}><Glyph name="search" /></button>
          <button type="button" className="p-1.5" aria-label="New email" onClick={compose}><Glyph name="write" /></button>
        </header>
        <aside className="hidden w-[212px] shrink-0 bg-[#f6f6f6] md:block">{side}</aside>
        <dialog ref={drawer} aria-label="Menu" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()} className="m-0 h-dvh max-h-none w-64 bg-[#f6f6f6] p-0 text-ink backdrop:bg-black/40">{side}</dialog>
        {full ? (
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">{body}</main>
        ) : (
          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-6 md:px-8">
            <div className={`page-in ${WIDE.has(pathname) ? 'max-w-[1600px]' : 'max-w-5xl'}`}>{body}</div>
          </main>
        )}
      </div>
      <CommandMenu pages={[...EVERYONE, ...leadPages]} />
      {composing && <Compose key={kind} onClose={() => setComposing(false)} />}
      <Toast />
    </div>
  );
}

const Kbd = ({ children, dark = false }: { children: ReactNode; dark?: boolean }) => <kbd aria-hidden className={`ml-auto hidden rounded-[3px] px-1.5 py-0.5 font-sans text-xs font-semibold md:inline ${dark ? 'bg-white/15' : 'bg-black/[0.07] text-[#555]'}`}>{children}</kbd>;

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
const Glyph = ({ name }: { name: Icon }) => (
  <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" className="shrink-0"><path d={PATHS[name]} /></svg>
);

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold leading-none">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
