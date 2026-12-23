import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DraftReview } from '@/components/DraftReview';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Review drafts' };

export default async function ReviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={await shellUser(user)}>
      <DraftReview />
    </Shell>
  );
}
