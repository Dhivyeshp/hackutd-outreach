import type { Metadata } from 'next';
import { Conversation } from '@/components/Conversation';
import { LoginScreen } from '@/components/LoginScreen';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Conversation' };

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([getCurrentUser(), params]);
  // Links from Slack land here, so sign in on the spot and come straight back.
  if (!user) return <LoginScreen denied={false} />;
  return (
    <Shell user={await shellUser(user)}>
      <Conversation key={id} id={id} />
    </Shell>
  );
}
