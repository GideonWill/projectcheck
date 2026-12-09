'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { getFirebaseClient } from '@/lib/firebase/client';
import {
  collection,
  getDocs,
  query,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { getCachedJobByCode } from '@/lib/offline-queue';
import { canViewJob } from '@/lib/permissions';
import type { UserRole } from '@/lib/types';
import { Camera, QrCode, Search, X } from 'lucide-react';

function getJobIdFromLink(value: string): string | null {
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/jobs\/([^/]+)\/?$/);
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

interface QrScanModalProps {
  open: boolean;
  onClose: () => void;
  role: UserRole;
}

export function QrScanModal({ open, onClose, role }: QrScanModalProps) {
  const router = useRouter();
  const [manualCode, setManualCode] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lookingUp, setLookingUp] = useState(false);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);

  async function openJobByCode(rawCode: string) {
    const code = rawCode.trim();
    if (!code) return;

    setStatusError(null);
    setLookingUp(true);

    const linkedJobId = getJobIdFromLink(code);
    if (linkedJobId) {
      onClose();
      router.push(`/jobs/${encodeURIComponent(linkedJobId)}`);
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await getCachedJobByCode(code);
        if (!cached || !canViewJob(role, cached.stage)) {
          setStatusError(`Offline: job "${code}" is not cached on this device.`);
          setLookingUp(false);
          return;
        }
        onClose();
        router.push(`/jobs/${cached.id}`);
        return;
      }

      const { db } = getFirebaseClient();
      const constraints: QueryConstraint[] = [
        where('code_key', '==', code.toUpperCase()),
      ];
      if (role === 'installer') {
        constraints.push(where('stage', 'in', ['approved', 'installed']));
      } else if (role === 'preparation') {
        constraints.push(where('stage', '==', 'approved'));
      }
      const result = await getDocs(
        query(collection(db, 'jobs'), ...constraints)
      );
      const data = result.docs[0];

      if (!data) {
        setStatusError(
          `Job "${code}" was not found or is not accessible for your role yet.`
        );
        setLookingUp(false);
        return;
      }

      onClose();
      router.push(`/jobs/${data.id}`);
    } catch {
      const cached = await getCachedJobByCode(code);
      if (cached && canViewJob(role, cached.stage)) {
        onClose();
        router.push(`/jobs/${cached.id}`);
        return;
      }
      setStatusError('Unable to look up job code.');
      setLookingUp(false);
    }
  }

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setStatusError(null);
    setCameraError(null);

    async function startScanner() {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Camera is unavailable on this device or browser. Type the job code below.'
        );
        return;
      }

      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;

        const scanner = new Html5Qrcode('qr-reader-region');
        scannerRef.current = scanner;

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (cancelled) return;
            cancelled = true;
            scanner
              .stop()
              .then(() => scanner.clear())
              .catch(() => {});
            void openJobByCode(decodedText);
          },
          () => {
            // Ignore per-frame decode misses
          }
        );
      } catch {
        if (!cancelled) {
          setCameraError(
            'Could not access the camera. Allow camera permission or type the job code below.'
          );
        }
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        active
          .stop()
          .then(() => active.clear())
          .catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault();
    void openJobByCode(manualCode);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan job QR code"
    >
      <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-lg text-slate-900 dark:text-white">
            <QrCode className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Scan job QR code
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 min-h-[220px] flex items-center justify-center relative">
          <div id="qr-reader-region" className="w-full" />
          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 bg-slate-900/95 text-slate-200 gap-2">
              <Camera className="h-8 w-8 text-amber-400" />
              <p className="text-sm font-medium">{cameraError}</p>
            </div>
          )}
        </div>

        <form onSubmit={handleManualSubmit} className="space-y-3">
          <label
            htmlFor="manual-job-code"
            className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
          >
            Or type job code
          </label>
          <div className="flex gap-2">
            <input
              id="manual-job-code"
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="e.g. CUR-001"
              className="flex-1 min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white uppercase"
            />
            <button
              type="submit"
              disabled={lookingUp || !manualCode.trim()}
              className="min-h-[48px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="h-4 w-4" />
              Open
            </button>
          </div>
        </form>

        {statusError && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-3.5 py-2.5 text-sm text-red-800 dark:text-red-200 font-medium"
          >
            {statusError}
          </div>
        )}
      </div>
    </div>
  );
}
