import { ConnectFromApp } from '@/components/DesktopHandoff';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Connect Gmail' };

export default async function DesktopGmail({ searchParams }: PageProps<'/desktop/gmail'>) {
  const [user, { done }] = await Promise.all([getCurrentUser(), searchParams]);
  return <ConnectFromApp who={user?.email ?? null} connected={!!done && !!user?.gmailConnected} />;
}
