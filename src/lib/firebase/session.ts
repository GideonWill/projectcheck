import 'server-only';
import { cookies } from 'next/headers';
import { getFirebaseAdmin } from '@/lib/firebase/admin';

export const SESSION_COOKIE_NAME = '__session';
export const SESSION_DURATION_MS = 5 * 24 * 60 * 60 * 1000;

export async function getVerifiedSession() {
  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionCookie) return null;

  try {
    return await getFirebaseAdmin().auth.verifySessionCookie(sessionCookie, true);
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string' &&
      (error.code === 'auth/session-cookie-expired' ||
        error.code === 'auth/session-cookie-revoked' ||
        error.code === 'auth/invalid-session-cookie')
    ) {
      return null;
    }
    throw error;
  }
}
