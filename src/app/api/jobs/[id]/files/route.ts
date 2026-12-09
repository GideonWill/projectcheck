import { NextResponse } from 'next/server';
import { canEditJobDetails } from '@/lib/auth';
import { getCurrentUserProfile } from '@/lib/auth';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCurrentUserProfile();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!session.profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const { id } = await params;

  try {
    const body = (await request.json()) as {
      storage_path?: unknown;
      file_name?: unknown;
      mime_type?: unknown;
    };
    if (
      typeof body.storage_path !== 'string' ||
      !body.storage_path.startsWith(`${id}/`) ||
      typeof body.file_name !== 'string'
    ) {
      return NextResponse.json({ error: 'Invalid file metadata.' }, { status: 400 });
    }

    const { db } = getFirebaseAdmin();
    const jobRef = db.collection('jobs').doc(id);
    const job = await jobRef.get();
    if (!job.exists) return NextResponse.json({ error: 'Job not found.' }, { status: 404 });
    if (
      !canEditJobDetails(
        session.profile.role,
        session.userId,
        { created_by: job.data()?.created_by, stage: job.data()?.stage }
      )
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const fileRef = jobRef.collection('job_files').doc(crypto.randomUUID());
    const file = {
      job_id: id,
      storage_path: body.storage_path,
      file_name: body.file_name,
      mime_type: typeof body.mime_type === 'string' ? body.mime_type : null,
      uploaded_by: session.userId,
      created_at: new Date().toISOString(),
    };
    await fileRef.create(file);
    return NextResponse.json({ file: { ...file, id: fileRef.id } }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to save file metadata.' },
      { status: 500 }
    );
  }
}
