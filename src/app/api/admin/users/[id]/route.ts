import { NextResponse } from 'next/server';
import { getCurrentUserProfile } from '@/lib/auth';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import type { UserRole } from '@/lib/types';

const VALID_ROLES: UserRole[] = [
  'measurement',
  'estimator',
  'preparation',
  'installer',
  'admin',
];

async function requireAdmin() {
  const session = await getCurrentUserProfile();
  if (!session) {
    return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (!session.profile || session.profile.role !== 'admin') {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { userId: session.userId };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const check = await requireAdmin();
  if ('error' in check) return check.error;
  const { id } = await params;

  try {
    const body = (await request.json()) as { name?: unknown; role?: unknown };
    const updates: { name?: string; role?: UserRole } = {};
    if (typeof body.name === 'string' && body.name.trim()) {
      updates.name = body.name.trim();
    }
    if (body.role !== undefined) {
      if (typeof body.role !== 'string' || !VALID_ROLES.includes(body.role as UserRole)) {
        return NextResponse.json({ error: 'Invalid role' }, { status: 400 });
      }
      updates.role = body.role as UserRole;
    }
    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No updates provided' }, { status: 400 });
    }

    const { db } = getFirebaseAdmin();
    const profileRef = db.collection('profiles').doc(id);
    const profile = await profileRef.get();
    if (!profile.exists) {
      return NextResponse.json({ error: 'User profile not found' }, { status: 404 });
    }
    await profileRef.update(updates);
    return NextResponse.json({ profile: { id, ...profile.data(), ...updates } });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to update user' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const check = await requireAdmin();
  if ('error' in check) return check.error;
  const { id } = await params;
  if (id === check.userId) {
    return NextResponse.json(
      { error: 'You cannot delete your own admin account.' },
      { status: 400 }
    );
  }

  try {
    const { auth, db } = getFirebaseAdmin();
    await auth.deleteUser(id);
    await db.collection('profiles').doc(id).delete();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to delete user' },
      { status: 400 }
    );
  }
}
