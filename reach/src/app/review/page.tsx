import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DraftReview } from '@/components/DraftReview';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Review drafts' };

export default async function ReviewPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role }}>
      <DraftReview />
    </Shell>
  );
}
