'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useEffect, useState, type ReactNode } from 'react';
import { CommandMenu } from './CommandMenu';
import { KindBoundary, KindProvider, TeamTabs, useKind, useUnread, useWaiting } from './KindContext';
import { TEAM } from '@/lib/kind';
import type { ShellUser } from '@/lib/shell-user';

interface NavItem {
  href: string;
  label: string;
}
const EVERYONE: NavItem[] = [
  { href: '/', label: 'Home' },
  { href: '/contacts', label: 'Contacts' },
  { href: '/activity', label: 'Sent mail' },
];
const LEAD: NavItem[] = [
  { href: '/admin/approvals', label: 'Approvals' },
  { href: '/admin', label: 'Results' },
  { href: '/admin/template', label: 'Template' },
  { href: '/admin/organizers', label: 'Team' },
];
/** Pages that fill the window and scroll inside: Home, the sheet, the board and the inboxes. */
const FULL = new Set(['/', '/contacts', '/admin/approvals', '/review']);
/** Pages built around a wide table or two columns. */
const WIDE = new Set(['/activity', '/admin/template', '/admin/organizers']);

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
  const onContact = pathname.startsWith('/c/');
  const current = pathname === '/admin/import' ? '/contacts' : pathname === '/review' || onContact ? '/' : pathname;
  const unread = useUnread();

  const full = (FULL.has(pathname) || onContact) && !offLimits;
  const body = (
    <KindBoundary keep={pathname === '/admin/import'}>
      {offLimits ? <p className="text-sm">{offLimits}</p> : children}
    </KindBoundary>
  );

  return (
    <div className="flex h-dvh flex-col">
      <div aria-hidden className={`h-[3px] shrink-0 bg-brand ${opening ? 'sweep' : ''}`} />
      <header className="flex shrink-0 items-center gap-x-6 border-b border-zinc-300 px-4 text-sm">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
        <img src="/brand/hackutd-on-light.svg" alt="HackUTD" width={84} height={24} className={`shrink-0 ${opening ? 'comet' : ''}`} />
        <nav aria-label="Main" className="flex min-w-0 flex-1 gap-5 overflow-x-auto">
          {[...EVERYONE, ...leadPages].map((item) => (
            <Link key={item.href} href={item.href} aria-current={current === item.href ? 'page' : undefined} className={`whitespace-nowrap py-3 ${current === item.href ? 'font-bold' : 'text-muted hover:text-ink'}`}>
              {item.label}
              {item.href === '/' && unread > 0 && <Badge n={unread} label={`${unread} unread in team chat`} />}
              {item.href === '/admin/approvals' && toApprove > 0 && <Badge n={toApprove} label={`${toApprove} waiting`} />}
            </Link>
          ))}
        </nav>
        <CommandMenu pages={[...EVERYONE, ...leadPages]} />
        <span className="hidden truncate sm:block" title={user.email}>{user.name || user.email}</span>
        <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className="shrink-0 text-muted hover:text-ink">Sign out</button>
      </header>
      {full ? (
        <main className="flex min-h-0 flex-1 flex-col">{body}</main>
      ) : (
        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-6 md:px-11">
          <div className={`page-in ${WIDE.has(pathname) ? 'max-w-[1600px]' : 'max-w-5xl'}`}>{body}</div>
        </main>
      )}
      {/* Team and a single contact don't belong to a tab. */}
      {current !== '/admin/organizers' && !onContact && <TeamTabs waiting={waiting} />}
    </div>
  );
}

function Badge({ n, label }: { n: number; label: string }) {
  return <span className="ml-1.5 rounded-full bg-ink px-1.5 text-xs font-bold tabular-nums text-white" aria-label={label}>{n}</span>;
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold leading-none">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
