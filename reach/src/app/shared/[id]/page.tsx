import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MailThread } from '@/components/MailThread';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Email' };

export default async function SharedPage({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([getCurrentUser(), params]);
  if (!user) redirect('/');
  return (
    <Shell user={await shellUser(user)}>
      <MailThread key={id} id={id} shared />
    </Shell>
  );
}
