import type { Job, JobStage, UserRole } from '@/lib/types';

export function canViewJob(role: UserRole, stage: JobStage): boolean {
  if (role === 'admin' || role === 'measurement' || role === 'estimator') {
    return true;
  }
  if (role === 'preparation') return stage === 'approved';
  return stage === 'approved' || stage === 'installed';
}

export function canCreateJob(role: UserRole): boolean {
  return role === 'measurement' || role === 'estimator' || role === 'admin';
}

export function canEditJobDetails(
  role: UserRole,
  userId: string,
  job: Pick<Job, 'created_by' | 'stage'>
): boolean {
  if (role === 'admin') return true;
  if (role === 'estimator') return job.stage !== 'installed';
  if (role === 'measurement') {
    return job.created_by === userId && job.stage === 'measured';
  }
  return false;
}

export function canDownloadExcel(role: UserRole): boolean {
  return role === 'estimator' || role === 'admin';
}

export function canTickChecklist(role: UserRole): boolean {
  return role === 'preparation' || role === 'installer' || role === 'admin';
}

export function canDeleteJob(role: UserRole): boolean {
  return role === 'admin';
}
