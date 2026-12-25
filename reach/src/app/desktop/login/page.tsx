import { OpenApp } from '@/components/DesktopHandoff';
import { getCurrentUser } from '@/lib/auth';
import { CHALLENGE } from '@/lib/desktop-login';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Open the app' };

export default async function DesktopLogin({ searchParams }: PageProps<'/desktop/login'>) {
  const { challenge } = await searchParams;
  return <OpenApp challenge={typeof challenge === 'string' && CHALLENGE.test(challenge) ? challenge : null} who={(await getCurrentUser())?.email ?? null} />;
}
