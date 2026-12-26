import { headers } from 'next/headers';
import { AppOnly } from '@/components/AppOnly';
import { Inbox } from '@/components/Inbox';
import { LoginScreen } from '@/components/LoginScreen';
import { Shell } from '@/components/Shell';
import { needsApp } from '@/lib/app-only';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: PageProps<'/'>) {
  const user = await getCurrentUser();
  const params = await searchParams;
  if (!user) return <LoginScreen denied={params.error !== undefined} />;
  if (needsApp((await headers()).get('user-agent'))) return <AppOnly who={user.email} />;
  return (
    <Shell user={await shellUser(user)}>
      <Inbox />
    </Shell>
  );
}
