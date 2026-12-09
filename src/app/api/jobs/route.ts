import { NextResponse } from 'next/server';
import { canCreateJob } from '@/lib/auth';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { getCurrentUserProfile } from '@/lib/auth';
import { isJobWindowInput, normalizeJobWindow } from '@/lib/job-validation';
import type { JobStage } from '@/lib/types';

interface CreateJobBody {
  code?: unknown;
  client_name?: unknown;
  phone?: unknown;
  address?: unknown;
  install_at?: unknown;
  measured_by?: unknown;
  notes?: unknown;
  sewing_machine?: unknown;
  extras?: unknown;
  windows?: unknown;
}

export async function POST(request: Request) {
  const session = await getCurrentUserProfile();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!session.profile || !canCreateJob(session.profile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = (await request.json()) as CreateJobBody;
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    const clientName =
      typeof body.client_name === 'string' ? body.client_name.trim() : '';
    const windows = Array.isArray(body.windows) ? body.windows : [];

    if (!code || !clientName || !windows.every(isJobWindowInput)) {
      return NextResponse.json(
        { error: 'A job code, client name, and valid windows are required.' },
        { status: 400 }
      );
    }

    const { db } = getFirebaseAdmin();
    const jobId = crypto.randomUUID();
    const now = new Date().toISOString();
    const job = {
      code,
      code_key: code.toUpperCase(),
      stage: 'measured' as JobStage,
      client_name: clientName,
      phone: typeof body.phone === 'string' && body.phone ? body.phone : null,
      address: typeof body.address === 'string' && body.address ? body.address : null,
      install_at:
        typeof body.install_at === 'string' && body.install_at
          ? body.install_at
          : null,
      measured_by:
        typeof body.measured_by === 'string' && body.measured_by
          ? body.measured_by
          : null,
      notes: typeof body.notes === 'string' && body.notes ? body.notes : null,
      sewing_machine: body.sewing_machine === true,
      extras: Array.isArray(body.extras)
        ? body.extras.filter((item): item is string => typeof item === 'string')
        : [],
      quote_ref: null,
      created_by: session.userId,
      created_at: now,
      updated_at: now,
      windows: windows.map((window) =>
        normalizeJobWindow(window, jobId, crypto.randomUUID())
      ),
      checklist_ticks: [],
    };
    const jobRef = db.collection('jobs').doc(jobId);
    const codeRef = db.collection('job_codes').doc(encodeURIComponent(code.toUpperCase()));

    await db.runTransaction(async (transaction) => {
      const codeSnapshot = await transaction.get(codeRef);
      if (codeSnapshot.exists) {
        throw new Error('A job with this code already exists.');
      }
      transaction.create(codeRef, { job_id: jobId });
      transaction.create(jobRef, job);
    });

    return NextResponse.json({ job: { ...job, id: jobId } }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to create job.';
    const status = message.includes('already exists') ? 409 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
