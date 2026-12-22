'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import type { ReactNode } from 'react';
import { Brand } from './Brand';
import { KindBoundary, KindProvider, KindSwitch } from './KindContext';

const EVERYONE = [
  { href: '/', label: 'Home' },
  { href: '/contacts', label: 'Contacts' },
  { href: '/activity', label: 'Sent mail' },
];
const ADMIN = [
  { href: '/admin', label: 'Results' },
  { href: '/admin/template', label: 'Template' },
  { href: '/admin/organizers', label: 'Team' },
];

export function Shell({ user, children }: { user: { name: string; email: string; role: string }; children: ReactNode }) {
  const pathname = usePathname();
  const nav = user.role === 'ADMIN' ? [...EVERYONE, ...ADMIN] : EVERYONE;
  // Import lives under Contacts, review under Home.
  const current = pathname === '/admin/import' ? '/contacts' : pathname === '/review' ? '/' : pathname;

  return (
    <KindProvider>
      <header className="bg-brand text-white">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-8 px-4 md:px-6">
          <div className="py-3">
            <Brand />
          </div>
          <div className="ml-auto flex items-center gap-4 py-2 text-sm md:order-last">
            {current !== '/admin/organizers' && <KindSwitch />}
            <span className="hidden text-white/80 lg:inline">{user.name || user.email}</span>
            <button type="button" onClick={() => signOut({ callbackUrl: '/' })} className="text-white/80 hover:text-white">
              Sign out
            </button>
          </div>
          <nav className="-mx-4 flex w-screen gap-5 overflow-x-auto px-4 md:mx-0 md:w-auto md:px-0">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={current === item.href ? 'page' : undefined}
                className={`whitespace-nowrap border-b-[3px] py-3 text-sm ${current === item.href ? 'border-[#f08a2c] font-semibold' : 'border-transparent text-white/80 hover:text-white'}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1500px] px-4 py-6 md:px-6">
        <KindBoundary keep={pathname === '/admin/import'}>{children}</KindBoundary>
      </main>
    </KindProvider>
  );
}

export function PageTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">{children}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
