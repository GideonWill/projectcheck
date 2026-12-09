import { redirect } from 'next/navigation';
import { getFirebaseAdmin } from '@/lib/firebase/admin';
import {
  getCurrentUserProfile,
  isFirebaseConfigured,
  isFirebaseWebConfigured,
} from '@/lib/auth';
import { AppHeader } from '@/components/AppHeader';
import { JobsListClient } from '@/components/JobsListClient';
import type { JobWithRelations } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const firebaseWebConfigured = isFirebaseWebConfigured();
  if (!isFirebaseConfigured()) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Firebase environment setup required
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {firebaseWebConfigured ? (
              <>
                Your Firebase web app settings are configured. Add the server-only{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">FIREBASE_ADMIN_CLIENT_EMAIL</code> and{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">FIREBASE_ADMIN_PRIVATE_KEY</code>{' '}
                to{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.env.local</code>, then restart the dev server.
              </>
            ) : (
              <>
                Add your Firebase web app values and the server-only Admin credentials from{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.env.example</code> to{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">.env.local</code>, then restart the dev server.
              </>
            )}
          </p>
        </div>
      </main>
    );
  }

  const session = await getCurrentUserProfile();
  if (!session) {
    redirect('/login');
  }

  if (!session.profile) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 p-6 space-y-3 shadow-sm">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Account profile not found
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            You are signed in as <strong>{session.email ?? session.userId}</strong>, but there is no matching Firebase profile. Run the Firebase seed script or ask an admin to assign your role.
          </p>
        </div>
      </main>
    );
  }

  const { db } = getFirebaseAdmin();
  const jobsCollection = db.collection('jobs');
  const jobsQuery =
    session.profile.role === 'installer'
      ? jobsCollection.where('stage', 'in', ['approved', 'installed'])
      : session.profile.role === 'preparation'
        ? jobsCollection.where('stage', '==', 'approved')
        : jobsCollection.orderBy('created_at', 'desc');
  const snapshot = await jobsQuery.get();
  const jobs = snapshot.docs.map((doc) => ({
    ...doc.data(),
    id: doc.id,
    windows: doc.data().windows ?? [],
    checklist_ticks: doc.data().checklist_ticks ?? [],
  })) as JobWithRelations[];

  return (
    <div className="min-h-screen">
      <AppHeader profile={session.profile} />
      <JobsListClient
        initialJobs={jobs}
        profile={session.profile}
      />
    </div>
  );
}
