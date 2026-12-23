import { redirect } from 'next/navigation';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { ledKinds } from '@/lib/roles';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || !ledKinds(user).length) redirect('/');
  return <Shell user={await shellUser(user)}>{children}</Shell>;
}
