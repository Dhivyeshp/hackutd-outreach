import { LoginScreen } from '@/components/LoginScreen';
import { OrganizerPanel } from '@/components/OrganizerPanel';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: PageProps<'/'>) {
  const user = await getCurrentUser();
  const params = await searchParams;
  if (!user) return <LoginScreen denied={params.error !== undefined} />;
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role }}>
      <OrganizerPanel />
    </Shell>
  );
}
