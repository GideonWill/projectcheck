'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getFirebaseClient } from '@/lib/firebase/client';
import { signOut } from 'firebase/auth';
import { useOfflineSync } from '@/components/OfflineSyncProvider';
import type { Profile } from '@/lib/types';
import {
  Blinds,
  CloudOff,
  LogOut,
  Moon,
  RefreshCw,
  Shield,
  Sun,
} from 'lucide-react';

interface AppHeaderProps {
  profile: Profile;
}

export function AppHeader({ profile }: AppHeaderProps) {
  const router = useRouter();
  const {
    isOnline,
    pendingCount,
    syncing,
    triggerSync,
    sessionError,
    syncError,
  } = useOfflineSync();
  const [dark, setDark] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('theme', next ? 'dark' : 'light');
    } catch {
      // Ignore
    }
  }

  async function handleSignOut() {
    setSignOutError(null);
    try {
      const response = await fetch('/api/auth/session', { method: 'DELETE' });
      if (!response.ok) throw new Error('Unable to end the secure session.');
      await signOut(getFirebaseClient().auth);
      router.replace('/login');
      router.refresh();
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : 'Unable to sign out.'
      );
    }
  }

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-5xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2">
        <Link
          href="/"
          className="flex items-center gap-2.5 min-w-0 text-slate-900 dark:text-white"
        >
          <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Blinds className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm sm:text-base truncate leading-tight">
              Project Status Check
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
              {profile.name} · <span className="capitalize">{profile.role}</span>
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {!isOnline && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700 px-2.5 py-1 text-xs font-semibold">
              <CloudOff className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void triggerSync()}
              disabled={!isOnline || syncing}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 text-slate-950 px-3 py-1.5 text-xs font-bold shadow-sm hover:bg-amber-400 disabled:opacity-75 cursor-pointer"
              title="Tap to sync queued changes"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>
                {syncing
                  ? 'Syncing...'
                  : `${pendingCount} waiting to sync`}
              </span>
            </button>
          )}

          {profile.role === 'admin' && (
            <Link
              href="/admin"
              className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-sm font-semibold"
            >
              <Shield className="h-4 w-4" />
              <span className="hidden sm:inline">Admin</span>
            </Link>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center cursor-pointer"
          >
            {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            className="min-h-[44px] min-w-[44px] sm:px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 text-sm font-semibold cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
      {(signOutError || sessionError || syncError) && (
        <p role="alert" className="max-w-5xl mx-auto px-4 pb-2 text-sm text-red-700 dark:text-red-300">
          {signOutError || sessionError || syncError}
        </p>
      )}
    </header>
  );
}
