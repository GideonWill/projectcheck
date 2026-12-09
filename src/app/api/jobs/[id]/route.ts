import { NextResponse } from 'next/server';
import type { DocumentReference } from 'firebase-admin/firestore';
import { canDeleteJob, canEditJobDetails } from '@/lib/auth';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { isJobWindowInput, normalizeJobWindow } from '@/lib/job-validation';
import type { Job, JobStage } from '@/lib/types';

const STAGES: JobStage[] = ['measured', 'quoted', 'approved', 'installed'];

function validStageChange(role: string, from: JobStage, to: JobStage): boolean {
  if (role === 'admin') return true;
  if (role === 'installer') return from === 'approved' && to === 'installed';
  if (role !== 'estimator') return false;
  return (
    (from === 'measured' && to === 'quoted') ||
    (from === 'quoted' && (to === 'approved' || to === 'measured')) ||
    (from === 'approved' && to === 'quoted')
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCurrentUserProfile();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const profile = session.profile;
  if (!profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await params;

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const { db } = getFirebaseAdmin();
    const jobRef = db.collection('jobs').doc(id);
    const nextCode =
      typeof body.code === 'string' ? body.code.trim() : undefined;
    const nextStage = body.stage;
    const detailFields = [
      'code',
      'client_name',
      'phone',
      'address',
      'install_at',
      'measured_by',
      'notes',
      'sewing_machine',
      'extras',
      'windows',
    ];
    const detailsUpdate = Object.fromEntries(
      Object.entries(body).filter(([key]) => detailFields.includes(key))
    );
    const hasDetails = Object.keys(detailsUpdate).length > 0;
    const hasQuoteRef = Object.prototype.hasOwnProperty.call(body, 'quote_ref');
    const role = profile.role;

    if (Object.keys(body).some((key) => ![...detailFields, 'stage', 'quote_ref'].includes(key))) {
      return NextResponse.json({ error: 'Invalid job fields.' }, { status: 400 });
    }
    if (
      (body.code !== undefined &&
        (typeof body.code !== 'string' || !body.code.trim())) ||
      (body.client_name !== undefined &&
        (typeof body.client_name !== 'string' || !body.client_name.trim())) ||
      (body.windows !== undefined &&
        (!Array.isArray(body.windows) ||
          !body.windows.every(isJobWindowInput) ||
          body.windows.some(
            (window) =>
              typeof window === 'object' &&
              window !== null &&
              'job_id' in window &&
              window.job_id !== id
          ))) ||
      (body.extras !== undefined &&
        (!Array.isArray(body.extras) ||
          !body.extras.every((item) => typeof item === 'string'))) ||
      (body.sewing_machine !== undefined &&
        typeof body.sewing_machine !== 'boolean') ||
      ['phone', 'address', 'install_at', 'measured_by', 'notes'].some(
        (field) =>
          body[field] !== undefined &&
          body[field] !== null &&
          typeof body[field] !== 'string'
      ) ||
      (body.quote_ref !== undefined &&
        body.quote_ref !== null &&
        typeof body.quote_ref !== 'string')
    ) {
      return NextResponse.json({ error: 'Invalid job details.' }, { status: 400 });
    }
    if (hasQuoteRef && role !== 'admin' && role !== 'estimator') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.runTransaction(async (transaction) => {
      const jobSnapshot = await transaction.get(jobRef);
      if (!jobSnapshot.exists) throw new Error('Job not found.');
      const existing = { id, ...jobSnapshot.data() } as Job;
      const updates: Record<string, unknown> = {};
      let logEntry: Record<string, unknown> | null = null;
      let codeReservation: DocumentReference | null = null;

      if (hasQuoteRef && role === 'estimator' && existing.stage === 'installed') {
        throw new Error('Installed jobs cannot be edited.');
      }

      if (hasDetails) {
        if (!canEditJobDetails(role, session.userId, existing)) {
          throw new Error('You are not allowed to edit this job.');
        }
        if (role === 'estimator' && existing.stage === 'installed') {
          throw new Error('Installed jobs cannot be edited.');
        }
        Object.assign(updates, detailsUpdate);
        if (Array.isArray(body.windows)) {
          updates.windows = body.windows.map((window) =>
            normalizeJobWindow(
              window,
              id,
              window.id ?? crypto.randomUUID()
            )
          );
        }
        if (nextCode !== undefined) {
          updates.code = nextCode;
          updates.code_key = nextCode.toUpperCase();
        }
      }

      if (hasQuoteRef) {
        updates.quote_ref =
          typeof body.quote_ref === 'string' && body.quote_ref.trim()
            ? body.quote_ref.trim()
            : null;
      }

      if (nextStage !== undefined) {
        if (!STAGES.includes(nextStage as JobStage)) {
          throw new Error('Invalid job stage.');
        }
        const stage = nextStage as JobStage;
        if (!validStageChange(role, existing.stage, stage)) {
          throw new Error('You are not allowed to make this stage change.');
        }
        const installAt =
          (updates.install_at as string | null | undefined) ?? existing.install_at;
        if ((stage === 'approved' || stage === 'installed') && !installAt) {
          throw new Error('An install date is required before approving this job.');
        }
        updates.stage = stage;
        logEntry = {
          job_id: id,
          from_stage: existing.stage,
          to_stage: stage,
          user_id: session.userId,
          user_name: profile.name,
          at: new Date().toISOString(),
        };
      }

      if (!Object.keys(updates).length) throw new Error('No valid updates provided.');
      updates.updated_at = new Date().toISOString();

      if (nextCode !== undefined && nextCode.toUpperCase() !== existing.code.toUpperCase()) {
        codeReservation = db
          .collection('job_codes')
          .doc(encodeURIComponent(nextCode.toUpperCase()));
        const nextCodeSnapshot = await transaction.get(codeReservation);
        if (nextCodeSnapshot.exists && nextCodeSnapshot.data()?.job_id !== id) {
          throw new Error('A job with this code already exists.');
        }
      }

      if (codeReservation) {
        transaction.set(codeReservation, { job_id: id });
        const oldCodeRef = db
          .collection('job_codes')
          .doc(encodeURIComponent(existing.code.toUpperCase()));
        transaction.delete(oldCodeRef);
      }
      if (logEntry) {
        const logRef = jobRef.collection('stage_log').doc();
        transaction.create(logRef, logEntry);
      }
      transaction.update(jobRef, updates);
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to update job.';
    const status = message === 'Job not found.' ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCurrentUserProfile();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!session.profile || !canDeleteJob(session.profile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { id } = await params;

  try {
    const { db, storage } = getFirebaseAdmin();
    const jobRef = db.collection('jobs').doc(id);
    const job = await jobRef.get();
    if (!job.exists) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });
    const codeRef = db
      .collection('job_codes')
      .doc(encodeURIComponent(String(job.data()?.code ?? '').toUpperCase()));
    await storage.deleteFiles({ prefix: `job-files/${id}/` });
    await db.recursiveDelete(jobRef);
    await codeRef.delete();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to delete job.' },
      { status: 500 }
    );
  }
}
