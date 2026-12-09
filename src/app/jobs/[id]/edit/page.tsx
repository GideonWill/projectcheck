import { notFound, redirect } from 'next/navigation';
import { getJob } from '@/lib/firebase/jobs';
import { canEditJobDetails, getCurrentUserProfile } from '@/lib/auth';
import { AppHeader } from '@/components/AppHeader';
import { JobForm } from '@/components/JobForm';
import type { JobWithRelations } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function EditJobPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getCurrentUserProfile();
  if (!session) redirect('/login');
  if (!session.profile) redirect('/');

  const job = await getJob(id);

  if (!job) notFound();

  const typedJob = job as JobWithRelations;
  if (!canEditJobDetails(session.profile.role, session.userId, typedJob)) {
    redirect(`/jobs/${id}`);
  }

  return (
    <div className="min-h-screen pb-10">
      <AppHeader profile={session.profile} />
      <JobForm mode="edit" profile={session.profile} initialJob={typedJob} />
    </div>
  );
}
