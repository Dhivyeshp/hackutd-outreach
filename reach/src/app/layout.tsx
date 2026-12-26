import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { isStaging } from '@/lib/staging';
import { Visits } from '@/components/Visits';
import './globals.css';

const inter = Inter({ variable: '--font-inter', subsets: ['latin'] });

export const metadata: Metadata = {
  title: { default: 'SPARK', template: '%s · SPARK' },
  description: 'Sponsor & Professor Automated Reach Kit. Personal outreach, sent from your own Gmail.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <Visits />
        {isStaging() && <p className="pointer-events-none fixed bottom-2 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#ffa21f] px-3.5 py-1 text-xs font-bold text-ink">Staging: only emails the team</p>}
      </body>
    </html>
  );
}
