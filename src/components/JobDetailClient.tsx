'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getFirebaseClient } from '@/lib/firebase/client';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
} from 'firebase/firestore';
import {
  canDeleteJob,
  canDownloadExcel,
  canEditJobDetails,
  canTickChecklist,
  canViewJob,
} from '@/lib/permissions';
import { evaluateChecklist, type ChecklistCategory } from '@/lib/checklist';
import { exportEstimateSheet } from '@/lib/excel';
import { formatDateTimeAccra } from '@/lib/format';
import {
  cacheJob,
  enqueueClearTicks,
  enqueueTick,
  getCachedJob,
} from '@/lib/offline-queue';
import { JobQrModal } from '@/components/JobQrModal';
import {
  STAGE_LABELS,
  type ChecklistTick,
  type JobFile,
  type JobStage,
  type JobWithRelations,
  type Profile,
  type StageLogEntry,
} from '@/lib/types';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit,
  FileText,
  MapPin,
  Phone,
  QrCode,
  RotateCcw,
  Trash2,
  User,
} from 'lucide-react';

interface StageLogWithUser extends StageLogEntry {
  user_name?: string;
}

interface JobDetailClientProps {
  jobId: string;
  initialJob: JobWithRelations | null;
  initialStageLog: StageLogWithUser[];
  initialFiles: JobFile[];
  profile: Profile;
}

const CATEGORY_ORDER: ChecklistCategory[] = [
  'Curtain fabrics',
  'Voiles',
  'Blinds',
  'Fittings',
  'Equipment',
];

async function updateJob(jobId: string, values: Record<string, unknown>) {
  const response = await fetch(`/api/jobs/${jobId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(values),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || 'Unable to update job.');
  }
}

async function updateChecklist(
  jobId: string,
  ticks: { item_key: string; ticked: boolean; ticked_at: string }[]
) {
  const response = await fetch(`/api/jobs/${jobId}/checklist`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticks }),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || 'Unable to save checklist.');
  }
}

export function JobDetailClient({
  jobId,
  initialJob,
  initialStageLog,
  initialFiles,
  profile,
}: JobDetailClientProps) {
  const router = useRouter();
  const [job, setJob] = useState<JobWithRelations | null>(initialJob);
  const [stageLog, setStageLog] = useState<StageLogWithUser[]>(initialStageLog);
  const [files] = useState<JobFile[]>(initialFiles);
  const [quoteRef, setQuoteRef] = useState(initialJob?.quote_ref ?? '');
  const [savingQuote, setSavingQuote] = useState(false);
  const [stageBusy, setStageBusy] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Load cached job if server didn't provide it (e.g. offline-created job)
  useEffect(() => {
    if (initialJob) {
      void cacheJob(initialJob);
      setQuoteRef(initialJob.quote_ref ?? '');
    } else {
      void getCachedJob(jobId).then((cached) => {
        if (cached && canViewJob(profile.role, cached.stage)) {
          setJob(cached);
          setQuoteRef(cached.quote_ref ?? '');
        } else {
          setJob(null);
        }
      });
    }
  }, [initialJob, jobId, profile.role]);

  const refreshJobFromServer = useCallback(async () => {
    if (jobId.startsWith('offline-')) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const cached = await getCachedJob(jobId);
      if (cached && canViewJob(profile.role, cached.stage)) setJob(cached);
      return;
    }

    try {
      const { db } = getFirebaseClient();
      const freshJob = await getDoc(doc(db, 'jobs', jobId));
      if (freshJob.exists()) {
        const data = freshJob.data();
        const typed = {
          ...data,
          id: freshJob.id,
          windows: data.windows ?? [],
          checklist_ticks: data.checklist_ticks ?? [],
        } as JobWithRelations;
        setJob(typed);
        setQuoteRef(typed.quote_ref ?? '');
        void cacheJob(typed);
      }

      const logsSnapshot = await getDocs(
        query(
          collection(db, 'jobs', jobId, 'stage_log'),
          orderBy('at', 'desc')
        )
      );
      setStageLog(
        logsSnapshot.docs.map((entry) => ({
          ...(entry.data() as Omit<StageLogEntry, 'id'>),
          id: entry.id,
          user_name: entry.data().user_name ?? 'Team member',
        }))
      );
    } catch (error) {
      setStageError(
        error instanceof Error ? error.message : 'Unable to refresh this job.'
      );
    }
  }, [jobId, profile.role]);

  // Realtime sync for checklist ticks & job updates (live across installers' phones)
  useEffect(() => {
    if (jobId.startsWith('offline-')) return;
    const { db } = getFirebaseClient();
    const unsubscribeJob = onSnapshot(
      doc(db, 'jobs', jobId),
      (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data();
        const updated = {
          ...data,
          id: snapshot.id,
          windows: data.windows ?? [],
          checklist_ticks: data.checklist_ticks ?? [],
        } as JobWithRelations;
        if (!canViewJob(profile.role, updated.stage)) {
          setJob(null);
          router.replace('/');
          return;
        }
        setJob(updated);
        setQuoteRef(updated.quote_ref ?? '');
        void cacheJob(updated);
      },
      (error) => setStageError(error.message)
    );
    const unsubscribeLog = onSnapshot(
      query(
        collection(db, 'jobs', jobId, 'stage_log'),
        orderBy('at', 'desc')
      ),
      (snapshot) => {
        setStageLog(
          snapshot.docs.map((entry) => ({
            ...(entry.data() as Omit<StageLogEntry, 'id'>),
            id: entry.id,
            user_name: entry.data().user_name ?? 'Team member',
          }))
        );
      },
      (error) => setStageError(error.message)
    );

    const handleSynced = () => {
      void refreshJobFromServer();
    };
    window.addEventListener('offline-sync-completed', handleSynced);

    return () => {
      unsubscribeJob();
      unsubscribeLog();
      window.removeEventListener('offline-sync-completed', handleSynced);
    };
  }, [jobId, profile.role, refreshJobFromServer, router]);

  const sortedWindows = useMemo(
    () => [...(job?.windows ?? [])].sort((a, b) => a.position - b.position),
    [job?.windows]
  );

  const checklist = useMemo(() => {
    if (!job) return null;
    return evaluateChecklist(job, sortedWindows, job.checklist_ticks ?? []);
  }, [job, sortedWindows]);

  const tickMap = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const t of job?.checklist_ticks ?? []) {
      map.set(t.item_key, t.ticked);
    }
    return map;
  }, [job?.checklist_ticks]);

  if (!job || !checklist) {
    return (
      <main className="max-w-3xl mx-auto px-4 py-8">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center space-y-3">
          <p className="font-semibold text-slate-800 dark:text-slate-200">
            Job not found or not available offline.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-semibold"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to jobs
          </Link>
        </div>
      </main>
    );
  }

  const allowEditDetails = canEditJobDetails(profile.role, profile.id, job);
  const allowTick =
    canTickChecklist(profile.role) && canViewJob(profile.role, job.stage);
  const allowExcel = canDownloadExcel(profile.role);
  const allowDelete = canDeleteJob(profile.role);
  const allowQuoteEdit =
    profile.role === 'admin' ||
    (profile.role === 'estimator' && job.stage !== 'installed');
  const allowEstimatorStage =
    profile.role === 'estimator' || profile.role === 'admin';
  const allowInstallerStage =
    profile.role === 'installer' || profile.role === 'admin';

  async function saveQuoteRef() {
    if (!job) return;
    setSavingQuote(true);
    setStageError(null);
    try {
      await updateJob(job.id, { quote_ref: quoteRef.trim() || null });
      setJob((prev) => (prev ? { ...prev, quote_ref: quoteRef.trim() || null } : prev));
    } catch (err) {
      setStageError(err instanceof Error ? err.message : 'Unable to save quote ref.');
    } finally {
      setSavingQuote(false);
    }
  }

  async function handleStageChange(nextStage: JobStage) {
    if (!job) return;
    setStageError(null);

    if (nextStage === 'approved' && !job.install_at) {
      setStageError(
        'Cannot approve this job without an install date. Tap Edit details to add the install date and time first.'
      );
      return;
    }

    setStageBusy(true);
    try {
      const updatePayload: { stage: JobStage; quote_ref?: string | null } = {
        stage: nextStage,
      };
      if (allowQuoteEdit) {
        updatePayload.quote_ref = quoteRef.trim() || null;
      }
      await updateJob(job.id, updatePayload);
      await refreshJobFromServer();
    } catch (err) {
      setStageError(
        err instanceof Error ? err.message : 'Unable to update stage.'
      );
    } finally {
      setStageBusy(false);
    }
  }

  async function toggleChecklistItem(itemKey: string) {
    if (!job || !allowTick) return;
    const nextTicked = !(tickMap.get(itemKey) === true);
    const now = new Date().toISOString();

    // Optimistic update
    setJob((prev) => {
      if (!prev) return prev;
      const ticks = [...(prev.checklist_ticks ?? [])];
      const idx = ticks.findIndex((t) => t.item_key === itemKey);
      const updatedTick: ChecklistTick = {
        job_id: prev.id,
        item_key: itemKey,
        ticked: nextTicked,
        ticked_by: profile.id,
        ticked_at: now,
      };
      if (idx >= 0) {
        ticks[idx] = updatedTick;
      } else {
        ticks.push(updatedTick);
      }
      const nextJob = { ...prev, checklist_ticks: ticks };
      void cacheJob(nextJob);
      return nextJob;
    });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueTick({
        jobId: job.id,
        itemKey,
        ticked: nextTicked,
        tickedBy: profile.id,
        tickedAt: now,
      });
      return;
    }

    try {
      await updateChecklist(job.id, [
        { item_key: itemKey, ticked: nextTicked, ticked_at: now },
      ]);
    } catch (error) {
      setStageError(
        error instanceof Error ? error.message : 'Unable to save checklist tick.'
      );
      await refreshJobFromServer();
      if (error instanceof TypeError) {
        await enqueueTick({
          jobId: job.id,
          itemKey,
          ticked: nextTicked,
          tickedBy: profile.id,
          tickedAt: now,
        });
      }
    }
  }

  async function handleClearTicks() {
    if (!job || !allowTick || !checklist) return;
    const now = new Date().toISOString();
    const itemKeys = checklist.items.map((i) => i.key);

    setJob((prev) => {
      if (!prev) return prev;
      const nextJob: JobWithRelations = {
        ...prev,
        checklist_ticks: itemKeys.map((k) => ({
          job_id: prev.id,
          item_key: k,
          ticked: false,
          ticked_by: profile.id,
          ticked_at: now,
        })),
      };
      void cacheJob(nextJob);
      return nextJob;
    });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueClearTicks({
        jobId: job.id,
        itemKeys,
        tickedBy: profile.id,
        tickedAt: now,
      });
      return;
    }

    try {
      await updateChecklist(
        job.id,
        itemKeys.map((item_key) => ({ item_key, ticked: false, ticked_at: now }))
      );
    } catch (error) {
      setStageError(
        error instanceof Error ? error.message : 'Unable to clear checklist.'
      );
      await refreshJobFromServer();
      if (error instanceof TypeError) {
        await enqueueClearTicks({
          jobId: job.id,
          itemKeys,
          tickedBy: profile.id,
          tickedAt: now,
        });
      }
    }
  }

  async function handleDeleteJob() {
    if (!job || !allowDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 5000);
      return;
    }

    setDeleting(true);
    try {
      const response = await fetch(`/api/jobs/${job.id}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || 'Unable to delete job.');
      }
      router.replace('/');
      router.refresh();
    } catch (err) {
      setStageError(err instanceof Error ? err.message : 'Unable to delete job.');
      setDeleting(false);
    }
  }

  const progressPct =
    checklist.total > 0
      ? Math.round((checklist.tickedCount / checklist.total) * 100)
      : 0;

  return (
    <main className="max-w-4xl mx-auto px-3 sm:px-6 py-5 space-y-5 pb-12">
      {/* Top navigation & quick actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 font-semibold text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          All jobs
        </Link>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setQrOpen(true)}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
          >
            <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Show job QR
          </button>

          {allowExcel && (
            <button
              type="button"
              onClick={() => exportEstimateSheet(job)}
              className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Download estimate sheet
            </button>
          )}

          {allowEditDetails && !job.id.startsWith('offline-') && (
            <Link
              href={`/jobs/${job.id}/edit`}
              className="min-h-[44px] px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm inline-flex items-center gap-2"
            >
              <Edit className="h-4 w-4" />
              Edit details
            </Link>
          )}
        </div>
      </div>

      {/* Stage Card */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
              {job.code}
            </div>
            <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
              {job.client_name}
            </h1>
          </div>
          <span className="px-3 py-1.5 rounded-full text-sm font-bold bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800">
            {STAGE_LABELS[job.stage]}
          </span>
        </div>

        {/* Quote ref */}
        <div className="space-y-1.5">
          <label className="block text-sm font-semibold text-slate-700 dark:text-slate-200">
            Quote reference or amount (GHS)
          </label>
          {allowQuoteEdit ? (
            <div className="flex gap-2">
              <input
                type="text"
                value={quoteRef}
                onChange={(e) => setQuoteRef(e.target.value)}
                placeholder="e.g. QT-204 · GHS 14,500"
                className="flex-1 min-h-[46px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                disabled={savingQuote}
                onClick={() => void saveQuoteRef()}
                className="min-h-[46px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-semibold text-sm cursor-pointer"
              >
                {savingQuote ? 'Saving...' : 'Save'}
              </button>
            </div>
          ) : (
            <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {job.quote_ref || 'Not entered yet'}
            </div>
          )}
        </div>

        {stageError && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-4 py-3 text-sm font-semibold text-red-800 dark:text-red-200 flex items-start gap-2"
          >
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
            <span>{stageError}</span>
          </div>
        )}

        {/* Stage action buttons */}
        <div className="flex flex-wrap gap-2.5 pt-1">
          {job.stage === 'measured' && allowEstimatorStage && (
            <button
              type="button"
              disabled={stageBusy}
              onClick={() => void handleStageChange('quoted')}
              className="min-h-[48px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer"
            >
              Mark as quoted
            </button>
          )}

          {job.stage === 'quoted' && allowEstimatorStage && (
            <>
              <button
                type="button"
                disabled={stageBusy}
                onClick={() => void handleStageChange('approved')}
                className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
              >
                Client approved: release to installers
              </button>
              <button
                type="button"
                disabled={stageBusy}
                onClick={() => void handleStageChange('measured')}
                className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-semibold cursor-pointer"
              >
                Back to estimators
              </button>
            </>
          )}

          {job.stage === 'approved' && allowInstallerStage && (
            <button
              type="button"
              disabled={stageBusy}
              onClick={() => void handleStageChange('installed')}
              className="min-h-[48px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
            >
              Mark as installed
            </button>
          )}

          {job.stage === 'approved' && allowEstimatorStage && (
            <button
              type="button"
              disabled={stageBusy}
              onClick={() => void handleStageChange('quoted')}
              className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-semibold cursor-pointer"
            >
              Back to quoted
            </button>
          )}
        </div>
      </section>

      {/* Packing Checklist */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Packing checklist ({checklist.tickedCount} / {checklist.total})
          </h2>
          {allowTick && (
            <button
              type="button"
              onClick={() => void handleClearTicks()}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Clear ticks
            </button>
          )}
        </div>

        {/* Progress bar */}
        <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              checklist.isComplete ? 'bg-emerald-500' : 'bg-amber-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Banner */}
        <div
          className={`rounded-xl px-4 py-3 text-sm font-bold flex items-center gap-2.5 border ${
            checklist.isComplete
              ? 'bg-emerald-50 text-emerald-900 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
          }`}
        >
          {checklist.isComplete ? (
            <CheckCircle2 className="h-5 w-5 shrink-0" />
          ) : (
            <AlertTriangle className="h-5 w-5 shrink-0" />
          )}
          <span>{checklist.bannerText}</span>
        </div>

        {/* Checklist items by category */}
        <div className="space-y-4">
          {CATEGORY_ORDER.map((category) => {
            const group = checklist.items.filter((i) => i.category === category);
            if (group.length === 0) return null;

            return (
              <div key={category} className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {category}
                </h3>
                <div className="space-y-2">
                  {group.map((item) => {
                    const checked = tickMap.get(item.key) === true;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        disabled={!allowTick}
                        onClick={() => void toggleChecklistItem(item.key)}
                        className={`w-full min-h-[56px] px-4 py-3 rounded-xl border text-left flex items-center gap-3.5 transition-colors ${
                          allowTick ? 'cursor-pointer' : 'cursor-default opacity-90'
                        } ${
                          checked
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:border-indigo-300'
                        }`}
                      >
                        <span
                          className={`h-7 w-7 rounded-lg border-2 flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {checked && <Check className="h-4 w-4 stroke-[3]" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div
                            className={`font-semibold ${
                              checked
                                ? 'line-through text-slate-500 dark:text-slate-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {item.label}
                          </div>
                          {item.sublabel && (
                            <div className="text-xs text-slate-600 dark:text-slate-400">
                              {item.sublabel}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Job Info & Windows */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Job information
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div className="flex items-start gap-2.5">
            <Phone className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs text-slate-500">Phone</div>
              <div className="font-medium">{job.phone || '—'}</div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <Calendar className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs text-slate-500">Install date (Africa/Accra)</div>
              <div className="font-medium">{formatDateTimeAccra(job.install_at)}</div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <MapPin className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs text-slate-500">Address</div>
              <div className="font-medium">{job.address || '—'}</div>
            </div>
          </div>

          <div className="flex items-start gap-2.5">
            <User className="h-4 w-4 text-slate-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs text-slate-500">Measured by</div>
              <div className="font-medium">{job.measured_by || '—'}</div>
            </div>
          </div>
        </div>

        {job.notes && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 text-sm whitespace-pre-wrap">
            <div className="text-xs font-bold uppercase text-slate-500 mb-1">
              Notes for installers
            </div>
            {job.notes}
          </div>
        )}

        {/* Windows list */}
        <div className="space-y-2 pt-2">
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
            Windows ({sortedWindows.length})
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 text-xs uppercase text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Sr</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Width</th>
                  <th className="px-3 py-2.5">Length</th>
                  <th className="px-3 py-2.5">Curtain yd</th>
                  <th className="px-3 py-2.5">Voile yd</th>
                  <th className="px-3 py-2.5">Code</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {sortedWindows.map((w) => (
                  <tr key={w.id}>
                    <td className="px-3 py-2.5 font-semibold">{w.position}</td>
                    <td className="px-3 py-2.5">{w.location}</td>
                    <td className="px-3 py-2.5 capitalize">{w.type}</td>
                    <td className="px-3 py-2.5">{w.width_text}</td>
                    <td className="px-3 py-2.5">{w.length_text}</td>
                    <td className="px-3 py-2.5">
                      {w.type === 'curtain' ? w.curtain_yards ?? '—' : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      {w.type === 'curtain' ? w.voile_yards ?? '—' : '—'}
                    </td>
                    <td className="px-3 py-2.5">{w.fabric_code || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {files.length > 0 && (
          <div className="space-y-1.5 pt-2">
            <div className="text-xs font-bold uppercase text-slate-500">
              Uploaded files
            </div>
            <div className="flex flex-wrap gap-2">
              {files.map((f) => (
                <span
                  key={f.id}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {f.file_name}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Stage Audit Log */}
      {stageLog.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="h-4 w-4 text-slate-400" />
            Stage history
          </h2>
          <ul className="space-y-2 text-sm">
            {stageLog.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1.5 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
              >
                <div>
                  <span className="font-semibold">{entry.user_name ?? 'User'}</span>{' '}
                  moved{' '}
                  <span className="font-medium">
                    {entry.from_stage ? STAGE_LABELS[entry.from_stage] : '—'}
                  </span>{' '}
                  →{' '}
                  <span className="font-semibold">
                    {STAGE_LABELS[entry.to_stage]}
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  {formatDateTimeAccra(entry.at)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Admin Delete */}
      {allowDelete && !job.id.startsWith('offline-') && (
        <div className="pt-2 flex justify-end">
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleDeleteJob()}
            className={`min-h-[48px] px-4 rounded-xl font-semibold text-sm inline-flex items-center gap-2 cursor-pointer ${
              confirmDelete
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/60'
            }`}
          >
            <Trash2 className="h-4 w-4" />
            {deleting
              ? 'Deleting...'
              : confirmDelete
              ? 'Tap again to confirm delete'
              : 'Delete job'}
          </button>
        </div>
      )}

      <JobQrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        jobId={job.id}
        jobCode={job.code}
        clientName={job.client_name}
      />
    </main>
  );
}
