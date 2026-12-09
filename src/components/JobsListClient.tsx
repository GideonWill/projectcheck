'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { getFirebaseClient } from '@/lib/firebase/client';
import {
  collection,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  where,
  type Firestore,
  type Query,
} from 'firebase/firestore';
import { evaluateChecklist } from '@/lib/checklist';
import { formatDateTimeAccra } from '@/lib/format';
import { exportManyJobsExcel } from '@/lib/excel';
import {
  canCreateJob,
  canDownloadExcel,
  canViewJob,
} from '@/lib/permissions';
import { cacheJobs, getAllCachedJobs } from '@/lib/offline-queue';
import { QrScanModal } from '@/components/QrScanModal';
import {
  STAGE_LABELS,
  type JobStage,
  type JobWithRelations,
  type Profile,
} from '@/lib/types';
import {
  Calendar,
  Download,
  MapPin,
  PackageCheck,
  Plus,
  QrCode,
  Search,
} from 'lucide-react';

type FilterValue = 'all' | JobStage;

interface JobsListClientProps {
  initialJobs: JobWithRelations[];
  profile: Profile;
}

const STAGE_BADGE_CLASS: Record<JobStage, string> = {
  measured:
    'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800',
  quoted:
    'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-950/70 dark:text-sky-200 dark:border-sky-800',
  approved:
    'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-950/70 dark:text-indigo-200 dark:border-indigo-800',
  installed:
    'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800',
};

function defaultFilterForRole(role: Profile['role']): FilterValue {
  if (role === 'installer') return 'approved';
  if (role === 'preparation') return 'approved';
  if (role === 'estimator') return 'measured';
  return 'all';
}

export function JobsListClient({ initialJobs, profile }: JobsListClientProps) {
  const [jobs, setJobs] = useState<JobWithRelations[]>(initialJobs);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterValue>(() =>
    defaultFilterForRole(profile.role)
  );
  const [scanOpen, setScanOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const storageKey = `jobs-filter:${profile.id}`;

  const allowedFilters: { value: FilterValue; label: string }[] = useMemo(() => {
    if (profile.role === 'installer') {
      return [
        { value: 'all', label: 'All' },
        { value: 'approved', label: STAGE_LABELS.approved },
        { value: 'installed', label: STAGE_LABELS.installed },
      ];
    }
    if (profile.role === 'preparation') {
      return [
        { value: 'all', label: 'All' },
        { value: 'approved', label: STAGE_LABELS.approved },
      ];
    }
    return [
      { value: 'all', label: 'All' },
      { value: 'measured', label: STAGE_LABELS.measured },
      { value: 'quoted', label: STAGE_LABELS.quoted },
      { value: 'approved', label: STAGE_LABELS.approved },
      { value: 'installed', label: STAGE_LABELS.installed },
    ];
  }, [profile.role]);

  // Restore saved filter per user
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey) as FilterValue | null;
      if (saved && allowedFilters.some((f) => f.value === saved)) {
        setFilter(saved);
      }
    } catch {
      // Ignore
    }
  }, [storageKey, allowedFilters]);

  function handleSelectFilter(next: FilterValue) {
    setFilter(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // Ignore
    }
  }

  const refreshJobs = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const cached = await getAllCachedJobs();
      const visible = cached.filter((job) =>
        canViewJob(profile.role, job.stage)
      );
      setJobs(visible);
      return;
    }

    try {
      const { db } = getFirebaseClient();
      const jobsQuery = makeJobsQuery(db, profile.role);
      const snapshot = await getDocs(jobsQuery);
      const typed = snapshot.docs
        .map((doc): JobWithRelations => ({
          ...doc.data(),
          id: doc.id,
          windows: doc.data().windows ?? [],
          checklist_ticks: doc.data().checklist_ticks ?? [],
        } as JobWithRelations))
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      // Also keep any offline-only jobs not yet synced
      const cached = await getAllCachedJobs();
      const offlineOnly = cached.filter(
        (job) =>
          job.id.startsWith('offline-') &&
          canViewJob(profile.role, job.stage)
      );
      const merged = [...offlineOnly, ...typed];
      setJobs(merged);
      void cacheJobs(typed);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load jobs.');
    }
  }, [profile.role]);

  // Cache initial jobs & subscribe to realtime updates + offline sync events
  useEffect(() => {
    if (initialJobs.length > 0) {
      void cacheJobs(initialJobs);
    }

    // Merge offline-created jobs on mount if any exist
    void getAllCachedJobs().then((cached) => {
      const offlineOnly = cached.filter(
        (job) =>
          job.id.startsWith('offline-') &&
          canViewJob(profile.role, job.stage)
      );
      if (offlineOnly.length > 0) {
        setJobs((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const toAdd = offlineOnly.filter((o) => !existingIds.has(o.id));
          return toAdd.length > 0 ? [...toAdd, ...prev] : prev;
        });
      }
    });

    const { db } = getFirebaseClient();
    const unsubscribe = onSnapshot(
      makeJobsQuery(db, profile.role),
      (snapshot) => {
        const typed = snapshot.docs
          .map((doc): JobWithRelations => ({
            ...doc.data(),
            id: doc.id,
            windows: doc.data().windows ?? [],
            checklist_ticks: doc.data().checklist_ticks ?? [],
          } as JobWithRelations))
          .sort((a, b) => b.created_at.localeCompare(a.created_at));
        void getAllCachedJobs().then((cached) => {
            const offlineOnly = cached.filter(
              (job) =>
                job.id.startsWith('offline-') &&
                canViewJob(profile.role, job.stage)
            );
          setJobs([...offlineOnly, ...typed]);
        });
        void cacheJobs(typed);
        setLoadError(null);
      },
      (error) => {
        setLoadError(error.message);
      }
    );

    const handleSyncDone = () => {
      void refreshJobs();
    };
    window.addEventListener('offline-sync-completed', handleSyncDone);
    window.addEventListener('offline-queue-changed', handleSyncDone);

    return () => {
      unsubscribe();
      window.removeEventListener('offline-sync-completed', handleSyncDone);
      window.removeEventListener('offline-queue-changed', handleSyncDone);
    };
  }, [initialJobs, profile.role, refreshJobs]);

  const stageCounts = useMemo(() => {
    const counts: Record<FilterValue, number> = {
      all: jobs.length,
      measured: 0,
      quoted: 0,
      approved: 0,
      installed: 0,
    };
    for (const j of jobs) {
      counts[j.stage] += 1;
    }
    return counts;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return jobs.filter((job) => {
      if (filter !== 'all' && job.stage !== filter) return false;
      if (!q) return true;
      return (
        job.client_name.toLowerCase().includes(q) ||
        job.code.toLowerCase().includes(q) ||
        (job.address ?? '').toLowerCase().includes(q)
      );
    });
  }, [jobs, filter, search]);

  const currentFilterLabel =
    allowedFilters.find((f) => f.value === filter)?.label ?? 'All';

  return (
    <main className="max-w-5xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      {/* Action bar */}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          onClick={() => setScanOpen(true)}
          className="min-h-[48px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-white font-semibold inline-flex items-center gap-2 shadow-xs cursor-pointer"
        >
          <QrCode className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          Scan job QR code
        </button>

        {canCreateJob(profile.role) && (
          <Link
            href="/jobs/new"
            className="min-h-[48px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold inline-flex items-center gap-2 shadow-xs"
          >
            <Plus className="h-5 w-5" />
            New job
          </Link>
        )}

        {canDownloadExcel(profile.role) && (
          <button
            type="button"
            onClick={() => exportManyJobsExcel(filteredJobs, currentFilterLabel)}
            disabled={filteredJobs.length === 0}
            className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold inline-flex items-center gap-2 shadow-xs cursor-pointer sm:ml-auto"
          >
            <Download className="h-5 w-5" />
            Download these jobs to Excel
          </button>
        )}
      </div>

      {/* Search */}
      {loadError && (
        <div role="alert" className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-4 py-3 text-sm text-red-800 dark:text-red-200">
          {loadError}
        </div>
      )}
      <div className="relative">
        <Search className="h-5 w-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by client, address, or job code..."
          className="w-full min-h-[48px] pl-11 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>

      {/* Stage filters */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Job stages">
        {allowedFilters.map((tab) => {
          const active = filter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectFilter(tab.value)}
              className={`min-h-[44px] px-3.5 rounded-xl font-semibold text-sm inline-flex items-center gap-2 border transition-colors cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {stageCounts[tab.value]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Job cards */}
      {filteredJobs.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center text-slate-600 dark:text-slate-400">
          No jobs match this filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {filteredJobs.map((job) => {
            const checklist =
              job.stage === 'approved'
                ? evaluateChecklist(job, job.windows ?? [], job.checklist_ticks ?? [])
                : null;

            return (
              <Link
                key={job.id}
                href={`/jobs/${job.id}`}
                className="block rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 p-4 shadow-xs transition-colors space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      {job.code}
                      {job.id.startsWith('offline-') && (
                        <span className="ml-2 text-amber-600 dark:text-amber-400">
                          · Waiting to sync
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">
                      {job.client_name}
                    </h2>
                  </div>

                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-bold border ${STAGE_BADGE_CLASS[job.stage]}`}
                  >
                    {STAGE_LABELS[job.stage]}
                  </span>
                </div>

                <div className="space-y-1 text-sm text-slate-600 dark:text-slate-300">
                  <div className="flex items-start gap-2">
                    <MapPin className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                    <span className="line-clamp-2">
                      {job.address?.trim() || 'No address recorded'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-slate-400 shrink-0" />
                    <span>{formatDateTimeAccra(job.install_at)}</span>
                  </div>
                </div>

                {checklist && (
                  <div
                    className={`rounded-xl px-3 py-2 text-sm font-semibold flex items-center gap-2 ${
                      checklist.isComplete
                        ? 'bg-emerald-50 text-emerald-900 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                        : 'bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
                    }`}
                  >
                    <PackageCheck className="h-4 w-4 shrink-0" />
                    <span>{checklist.cardProgressText}</span>
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}

      <QrScanModal
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        role={profile.role}
      />
    </main>
  );
}

function makeJobsQuery(db: Firestore, role: Profile['role']): Query {
  const jobs = collection(db, 'jobs');
  if (role === 'installer') {
    return query(jobs, where('stage', 'in', ['approved', 'installed']));
  }
  if (role === 'preparation') {
    return query(jobs, where('stage', '==', 'approved'));
  }
  return query(jobs, orderBy('created_at', 'desc'));
}
