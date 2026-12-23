import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActivityLog } from '@/components/ActivityLog';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sent mail' };

export default async function ActivityPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={await shellUser(user)}>
      <ActivityLog />
    </Shell>
  );
}
