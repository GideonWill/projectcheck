import { redirect } from 'next/navigation';
import { getCurrentUserProfile } from '@/lib/auth';
import { AppHeader } from '@/components/AppHeader';
import { AdminUsersClient } from '@/components/AdminUsersClient';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  const session = await getCurrentUserProfile();
  if (!session) redirect('/login');
  if (!session.profile) redirect('/');
  if (session.profile.role !== 'admin') redirect('/');

  return (
    <div className="min-h-screen">
      <AppHeader profile={session.profile} />
      <AdminUsersClient currentUserId={session.userId} />
    </div>
  );
}
