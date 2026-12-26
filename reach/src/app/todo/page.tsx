import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OrganizerPanel } from '@/components/OrganizerPanel';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Needs you' };

export default async function TodoPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={await shellUser(user)}>
      <OrganizerPanel />
    </Shell>
  );
}
