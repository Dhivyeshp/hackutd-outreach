import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActivityLog } from '@/components/ActivityLog';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sent mail' };

export default async function ActivityPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role }}>
      <ActivityLog />
    </Shell>
  );
}
