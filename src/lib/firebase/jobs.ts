import 'server-only';
import type { JobWithRelations, JobFile, StageLogEntry } from '@/lib/types';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

export async function getJob(jobId: string): Promise<JobWithRelations | null> {
  const { db } = getFirebaseAdmin();
  const snapshot = await db.collection('jobs').doc(jobId).get();
  if (!snapshot.exists) return null;

  const data = snapshot.data();
  if (!data) return null;
  return {
    ...(data as Omit<JobWithRelations, 'id'>),
    id: snapshot.id,
    windows: data.windows ?? [],
    checklist_ticks: data.checklist_ticks ?? [],
  };
}

export async function getJobFiles(jobId: string): Promise<JobFile[]> {
  const { db } = getFirebaseAdmin();
  const snapshot = await db
    .collection('jobs')
    .doc(jobId)
    .collection('job_files')
    .get();
  return snapshot.docs.map((doc) => ({
    ...(doc.data() as Omit<JobFile, 'id'>),
    id: doc.id,
  }));
}

export async function getStageLog(jobId: string): Promise<StageLogEntry[]> {
  const { db } = getFirebaseAdmin();
  const snapshot = await db
    .collection('jobs')
    .doc(jobId)
    .collection('stage_log')
    .get();
  return snapshot.docs
    .map((doc) => ({
      ...(doc.data() as Omit<StageLogEntry, 'id'>),
      id: doc.id,
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

export async function getNextJobCode(): Promise<string> {
  const { db } = getFirebaseAdmin();
  const snapshot = await db.collection('jobs').get();
  const maxNumber = snapshot.docs.reduce((max, doc) => {
    const match = String(doc.data().code ?? '').match(/^CUR-(\d+)$/i);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `CUR-${String(maxNumber + 1).padStart(3, '0')}`;
}
