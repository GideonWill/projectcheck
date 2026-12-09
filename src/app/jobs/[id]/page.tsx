import { notFound, redirect } from 'next/navigation';
import { getJob, getJobFiles, getStageLog } from '@/lib/firebase/jobs';
import { getCurrentUserProfile } from '@/lib/auth';
import { AppHeader } from '@/components/AppHeader';
import { JobDetailClient } from '@/components/JobDetailClient';
import { canViewJob } from '@/lib/permissions';
import type { JobFile, JobWithRelations, StageLogEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getCurrentUserProfile();
  const jobPath = `/jobs/${encodeURIComponent(id)}`;
  if (!session) redirect(`/login?next=${encodeURIComponent(jobPath)}`);
  if (!session.profile) redirect('/');

  // Offline-created jobs are hydrated client-side from IndexedDB
  if (id.startsWith('offline-')) {
    return (
      <div className="min-h-screen">
        <AppHeader profile={session.profile} />
        <JobDetailClient
          jobId={id}
          initialJob={null}
          initialStageLog={[]}
          initialFiles={[]}
          profile={session.profile}
        />
      </div>
    );
  }

  const job = await getJob(id);

  if (!job) {
    // Installers cannot view jobs until they are approved.
    notFound();
  }

  if (!canViewJob(session.profile.role, job.stage)) notFound();

  const [logs, files] = await Promise.all([getStageLog(id), getJobFiles(id)]);

  return (
    <div className="min-h-screen">
      <AppHeader profile={session.profile} />
      <JobDetailClient
        jobId={id}
        initialJob={job as JobWithRelations}
        initialStageLog={logs as (StageLogEntry & { user_name?: string })[]}
        initialFiles={files as JobFile[]}
        profile={session.profile}
      />
    </div>
  );
}
