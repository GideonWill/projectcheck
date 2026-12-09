import { redirect } from 'next/navigation';
import { getNextJobCode } from '@/lib/firebase/jobs';
import { canCreateJob, getCurrentUserProfile } from '@/lib/auth';
import { AppHeader } from '@/components/AppHeader';
import { JobForm } from '@/components/JobForm';

export const dynamic = 'force-dynamic';

export default async function NewJobPage() {
  const session = await getCurrentUserProfile();
  if (!session) redirect('/login');
  if (!session.profile) redirect('/');
  if (!canCreateJob(session.profile.role)) redirect('/');

  const nextCode = await getNextJobCode();

  return (
    <div className="min-h-screen pb-10">
      <AppHeader profile={session.profile} />
      <JobForm
        mode="create"
        profile={session.profile}
        suggestedCode={nextCode}
      />
    </div>
  );
}
