import { LoginScreen } from '@/components/LoginScreen';
import { OrganizerPanel } from '@/components/OrganizerPanel';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: PageProps<'/'>) {
  const user = await getCurrentUser();
  const params = await searchParams;
  if (!user) return <LoginScreen denied={params.error !== undefined} />;
  return (
    <Shell user={await shellUser(user)}>
      <OrganizerPanel />
    </Shell>
  );
}
