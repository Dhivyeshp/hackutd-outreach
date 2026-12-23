'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useState, type ReactNode } from 'react';
import { Brand } from './Brand';
import { Icon, type IconName } from './Icon';
import { KindBoundary, KindProvider, TeamTabs, useKind, useWaiting } from './KindContext';
import { TEAM } from '@/lib/kind';
import type { ShellUser } from '@/lib/shell-user';
import { Avatar } from './ui';

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
}
const EVERYONE: NavItem[] = [
  { href: '/', label: 'Home', icon: 'home' },
  { href: '/contacts', label: 'Contacts', icon: 'contacts' },
  { href: '/activity', label: 'Sent mail', icon: 'sent' },
];
const LEAD: NavItem[] = [
  { href: '/admin/approvals', label: 'Approvals', icon: 'approvals' },
  { href: '/admin', label: 'Results', icon: 'results' },
  { href: '/admin/template', label: 'Template', icon: 'template' },
  { href: '/admin/organizers', label: 'Team', icon: 'team' },
];
/** Pages built around a wide table or two columns. */
const WIDE = new Set(['/contacts', '/activity', '/admin/approvals', '/admin/template', '/admin/organizers']);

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
  const { kind, user } = useKind();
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
  // Import lives under Contacts, review under Home.
  const current = pathname === '/admin/import' ? '/contacts' : pathname === '/review' ? '/' : pathname;

  const isTeam = current === '/admin/organizers';
  const wide = WIDE.has(pathname);
  const link = (item: NavItem) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={current === item.href ? 'page' : undefined}
      className={`flex items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-2 text-sm transition-colors duration-150 ${current === item.href ? 'bg-white/12 font-semibold text-white [&_svg]:text-scarlet' : 'text-white/70 hover:bg-white/8 hover:text-white'}`}
    >
      <Icon name={item.icon} />
      {item.label}
      {item.href === '/admin/approvals' && toApprove > 0 && <span className="ml-auto rounded bg-white px-1.5 text-xs font-bold tabular-nums text-ink" aria-label={`${toApprove} waiting`}>{toApprove}</span>}
    </Link>
  );
  const signOutButton = (
    <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className="rounded text-xs text-white/65 hover:text-white">
      Sign out
    </button>
  );

  return (
    <div className="md:flex">
        <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-ink p-3 text-white md:flex">
          <div className="px-2 pb-2 pt-3"><Brand on="dark" animate={opening} /></div>
          {/* Team is one list for everyone, so the switch hides there without moving the links. */}
          <div className={`mt-4 ${isTeam ? 'invisible' : ''}`}><TeamTabs /></div>
          <nav aria-label="Main" className="mt-4 space-y-0.5">{EVERYONE.map(link)}</nav>
          {isLead && (
            <nav aria-label="Lead" className="mt-6 space-y-0.5">
              <p className="px-2.5 pb-1 text-xs font-medium text-white/55">{user.isAdmin ? 'Admin' : 'Team lead'}</p>
              {leadPages.map(link)}
            </nav>
          )}
          <div className="mt-auto flex items-center gap-2.5 px-1.5 py-1.5">
            <Avatar name={user.name || user.email} />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-medium" title={user.email}>{user.name || user.email}</div>
              {signOutButton}
            </div>
          </div>
        </aside>

        <header className="bg-ink px-4 pt-4 text-white md:hidden">
          <div className="flex items-center justify-between"><Brand on="dark" animate={opening} />{signOutButton}</div>
          {!isTeam && <div className="mt-3"><TeamTabs /></div>}
          <nav aria-label="Main" className="-mx-4 mt-2 flex gap-1 overflow-x-auto px-4 pb-2">{[...EVERYONE, ...leadPages].map(link)}</nav>
        </header>

        <main className="min-w-0 flex-1">
          <div aria-hidden className={`h-1 bg-brand ${opening ? 'sweep' : ''}`} />
          <div className="px-4 py-6 md:px-10 md:py-9">
          <div className={`page-in mx-auto w-full ${wide ? 'max-w-[1600px]' : 'max-w-5xl'}`}>
            <KindBoundary keep={pathname === '/admin/import'}>
              {offLimits ? <p className="text-sm">{offLimits}</p> : children}
            </KindBoundary>
          </div>
          </div>
        </main>
    </div>
  );
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-4xl font-medium leading-none">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
