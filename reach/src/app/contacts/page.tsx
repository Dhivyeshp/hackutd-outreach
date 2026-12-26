import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ContactSheet } from '@/components/ContactSheet';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';
import { shellUser } from '@/lib/shell-user';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Contacts' };

export default async function ContactsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={await shellUser(user)}>
      <ContactSheet />
    </Shell>
  );
}
