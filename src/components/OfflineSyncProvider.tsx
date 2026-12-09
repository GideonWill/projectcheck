'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { getFirebaseClient, isFirebaseClientConfigured } from '@/lib/firebase/client';
import { onIdTokenChanged } from 'firebase/auth';
import { getPendingQueue, syncOfflineQueue } from '@/lib/offline-queue';

interface OfflineContextValue {
  isOnline: boolean;
  pendingCount: number;
  syncing: boolean;
  triggerSync: () => Promise<void>;
  sessionError: string | null;
  syncError: string | null;
}

const OfflineContext = createContext<OfflineContextValue>({
  isOnline: true,
  pendingCount: 0,
  syncing: false,
  triggerSync: async () => {},
  sessionError: null,
  syncError: null,
});

export function useOfflineSync() {
  return useContext(OfflineContext);
}

export function OfflineSyncProvider({ children }: { children: ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const refreshPendingCount = useCallback(async () => {
    const queue = await getPendingQueue();
    setPendingCount(queue.length);
  }, []);

  const triggerSync = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (!isFirebaseClientConfigured()) return;

    const queue = await getPendingQueue();
    if (queue.length === 0) {
      setPendingCount(0);
      setSyncError(null);
      return;
    }

    setSyncing(true);
    try {
      const result = await syncOfflineQueue();
      await refreshPendingCount();
      setSyncError(
        result.failed > 0
          ? 'Some offline changes could not be synced. They are still queued.'
          : null
      );
      if (result.synced > 0 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('offline-sync-completed'));
      }
    } catch (error) {
      setSyncError(
        error instanceof Error ? error.message : 'Unable to sync offline changes.'
      );
    } finally {
      setSyncing(false);
    }
  }, [refreshPendingCount]);

  useEffect(() => {
    if (!isFirebaseClientConfigured()) return;
    const { auth } = getFirebaseClient();
    const unsubscribeAuth = onIdTokenChanged(auth, async (user) => {
      if (!user) return;
      try {
        const idToken = await user.getIdToken();
        const response = await fetch('/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        });
        if (!response.ok) {
          const result = await response.json();
          throw new Error(result.error || 'Unable to refresh your session.');
        }
        setSessionError(null);
      } catch (error) {
        setSessionError(
          error instanceof Error ? error.message : 'Unable to refresh your session.'
        );
      }
    });
    return unsubscribeAuth;
  }, []);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    void refreshPendingCount();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // Ignore service worker registration errors
      });
    }

    const handleOnline = () => {
      setIsOnline(true);
      void triggerSync();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleQueueChanged = () => {
      void refreshPendingCount();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('offline-queue-changed', handleQueueChanged);

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void triggerSync();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('offline-queue-changed', handleQueueChanged);
    };
  }, [refreshPendingCount, triggerSync]);

  return (
    <OfflineContext.Provider
      value={{ isOnline, pendingCount, syncing, triggerSync, sessionError, syncError }}
    >
      {children}
    </OfflineContext.Provider>
  );
}
