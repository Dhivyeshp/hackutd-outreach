import { redirect } from 'next/navigation';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'ADMIN') redirect('/');
  return <Shell user={{ name: user.name, email: user.email, role: user.role }}>{children}</Shell>;
}
