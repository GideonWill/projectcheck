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

export async function GET() {
  const check = await requireAdmin();
  if ('error' in check) return check.error;

  try {
    const { auth, db } = getFirebaseAdmin();
    const [users, profiles] = await Promise.all([
      (async () => {
        const allUsers = [];
        let pageToken: string | undefined;
        do {
          const page = await auth.listUsers(1000, pageToken);
          allUsers.push(...page.users);
          pageToken = page.pageToken;
        } while (pageToken);
        return allUsers;
      })(),
      db.collection('profiles').get(),
    ]);
    const profileMap = new Map(profiles.docs.map((doc) => [doc.id, doc.data()]));
    const combined = users.map((user) => {
      const profile = profileMap.get(user.uid);
      return {
        id: user.uid,
        email: user.email ?? '',
        name: profile?.name ?? user.email ?? 'Unnamed user',
        role: (profile?.role ?? 'measurement') as UserRole,
        created_at: user.metadata.creationTime,
      };
    });
    return NextResponse.json({ users: combined });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to list users' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const check = await requireAdmin();
  if ('error' in check) return check.error;

  try {
    const body = (await request.json()) as {
      email?: unknown;
      password?: unknown;
      name?: unknown;
      role?: unknown;
    };
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const role = body.role;

    if (
      !email ||
      password.length < 6 ||
      !name ||
      typeof role !== 'string' ||
      !VALID_ROLES.includes(role as UserRole)
    ) {
      return NextResponse.json(
        { error: 'Name, email, password (at least 6 characters), and a valid role are required.' },
        { status: 400 }
      );
    }

    const { auth, db } = getFirebaseAdmin();
    const user = await auth.createUser({ email, password, displayName: name });
    try {
      await db.collection('profiles').doc(user.uid).create({
        id: user.uid,
        name,
        role,
      });
    } catch (error) {
      await auth.deleteUser(user.uid);
      throw error;
    }

    return NextResponse.json(
      {
        user: {
          id: user.uid,
          email: user.email ?? email,
          name,
          role,
          created_at: user.metadata.creationTime,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unable to create user' },
      { status: 400 }
    );
  }
}
