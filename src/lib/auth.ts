import { getFirebaseAdmin } from '@/lib/firebase/admin';
import { getVerifiedSession } from '@/lib/firebase/session';
import type { Profile } from '@/lib/types';

export {
  canCreateJob,
  canDeleteJob,
  canDownloadExcel,
  canEditJobDetails,
  canTickChecklist,
} from '@/lib/permissions';

export function isFirebaseWebConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET &&
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID
  );
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(
    process.env.FIREBASE_ADMIN_CLIENT_EMAIL &&
      process.env.FIREBASE_ADMIN_PRIVATE_KEY
  );
}

export function isFirebaseConfigured(): boolean {
  return isFirebaseWebConfigured() && isFirebaseAdminConfigured();
}

export async function getCurrentUserProfile(): Promise<{
  userId: string;
  email: string | null;
  profile: Profile | null;
} | null> {
  if (!isFirebaseConfigured()) return null;
  const user = await getVerifiedSession();
  if (!user) return null;

  const { db } = getFirebaseAdmin();
  const profileSnapshot = await db.collection('profiles').doc(user.uid).get();
  const profile = profileSnapshot.exists
    ? ({ id: profileSnapshot.id, ...profileSnapshot.data() } as Profile)
    : null;

  return {
    userId: user.uid,
    email: user.email ?? null,
    profile,
  };
}
