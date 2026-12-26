import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Shell } from '@/components/Shell';
import { TagPage } from '@/components/TagPage';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Tag' };

export default async function Tag({ params }: { params: Promise<{ id: string }> }) {
  const [user, { id }] = await Promise.all([getCurrentUser(), params]);
  if (!user) redirect('/');
  return (
    <Shell user={await shellUser(user)}>
      <TagPage key={id} id={id} />
    </Shell>
  );
}
