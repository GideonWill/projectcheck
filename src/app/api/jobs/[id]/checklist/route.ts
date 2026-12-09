import { NextResponse } from 'next/server';
import { getCurrentUserProfile } from '@/lib/auth';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import type { ChecklistTick, JobStage } from '@/lib/types';

interface ChecklistUpdate {
  item_key: string;
  ticked: boolean;
  ticked_at?: string;
}

function isChecklistUpdate(value: unknown): value is ChecklistUpdate {
  if (!value || typeof value !== 'object') return false;
  const tick = value as Record<string, unknown>;
  return (
    typeof tick.item_key === 'string' &&
    tick.item_key.length > 0 &&
    typeof tick.ticked === 'boolean' &&
    (tick.ticked_at === undefined ||
      (typeof tick.ticked_at === 'string' &&
        Number.isFinite(Date.parse(tick.ticked_at))))
  );
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getCurrentUserProfile();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const profile = session.profile;
  if (!profile || !['admin', 'installer', 'preparation'].includes(profile.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { id } = await params;

  try {
    const body = (await request.json()) as { ticks?: unknown };
    if (!Array.isArray(body.ticks)) {
      return NextResponse.json({ error: 'Invalid checklist update.' }, { status: 400 });
    }
    const ticks: ChecklistUpdate[] = [];
    for (const tick of body.ticks) {
      if (!isChecklistUpdate(tick)) {
        return NextResponse.json({ error: 'Invalid checklist update.' }, { status: 400 });
      }
      ticks.push(tick);
    }
    const { db } = getFirebaseAdmin();
    const jobRef = db.collection('jobs').doc(id);
    await db.runTransaction(async (transaction) => {
      const jobSnapshot = await transaction.get(jobRef);
      if (!jobSnapshot.exists) throw new Error('Job not found.');
      const jobData = jobSnapshot.data()!;
      if (
        profile.role === 'installer' &&
        !(['approved', 'installed'] as JobStage[]).includes(jobData.stage)
      ) {
        throw new Error('This job is not available to installers.');
      }
      if (profile.role === 'preparation' && jobData.stage !== 'approved') {
        throw new Error('Preparation staff can only update approved jobs.');
      }

      const currentTicks = (jobData.checklist_ticks ?? []) as ChecklistTick[];
      const tickMap = new Map(currentTicks.map((tick) => [tick.item_key, tick]));
      const now = new Date().toISOString();
      for (const item of ticks) {
        const current = tickMap.get(item.item_key);
        const tickedAt = item.ticked_at ?? now;
        if (current && new Date(current.ticked_at).getTime() > new Date(tickedAt).getTime()) {
          continue;
        }
        tickMap.set(item.item_key, {
          job_id: id,
          item_key: item.item_key,
          ticked: item.ticked,
          ticked_by: session.userId,
          ticked_at: tickedAt,
        });
      }

      transaction.update(jobRef, {
        checklist_ticks: [...tickMap.values()],
        updated_at: now,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save checklist.';
    const status = message === 'Job not found.' ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
