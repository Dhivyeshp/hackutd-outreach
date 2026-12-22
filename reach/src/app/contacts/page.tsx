import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ContactSheet } from '@/components/ContactSheet';
import { Shell } from '@/components/Shell';
import { getCurrentUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Contacts' };

export default async function ContactsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/');
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role }}>
      <ContactSheet />
    </Shell>
  );
}
