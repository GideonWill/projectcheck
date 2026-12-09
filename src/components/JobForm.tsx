'use client';

import { useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getFirebaseClient } from '@/lib/firebase/client';
import { ref, uploadBytes } from 'firebase/storage';
import {
  extractBracketRemarks,
  fromDateTimeLocalAccra,
  toDateTimeLocalAccra,
} from '@/lib/format';
import { clientNameFromFileName, parseSpreadsheetImport } from '@/lib/excel';
import { extractPdfRowsText } from '@/lib/pdf';
import { enqueueCreateJob } from '@/lib/offline-queue';
import type { JobWithRelations, Profile, WindowType } from '@/lib/types';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';

interface WindowDraft {
  id?: string;
  localKey: string;
  position: string;
  location: string;
  type: WindowType;
  width_text: string;
  length_text: string;
  curtain_yards: string;
  voile_yards: string;
  fabric_code: string;
  remarks: string;
}

interface JobFormProps {
  mode: 'create' | 'edit';
  profile: Profile;
  suggestedCode?: string;
  initialJob?: JobWithRelations;
}

function makeEmptyWindow(position: number): WindowDraft {
  return {
    localKey: crypto.randomUUID(),
    position: String(position),
    location: '',
    type: 'curtain',
    width_text: '',
    length_text: '',
    curtain_yards: '',
    voile_yards: '',
    fabric_code: '',
    remarks: '',
  };
}

export function JobForm({
  mode,
  profile,
  suggestedCode = 'CUR-001',
  initialJob,
}: JobFormProps) {
  const router = useRouter();

  const [code, setCode] = useState(initialJob?.code ?? suggestedCode);
  const [clientName, setClientName] = useState(initialJob?.client_name ?? '');
  const [phone, setPhone] = useState(initialJob?.phone ?? '');
  const [address, setAddress] = useState(initialJob?.address ?? '');
  const [installAtLocal, setInstallAtLocal] = useState(
    toDateTimeLocalAccra(initialJob?.install_at)
  );
  const [measuredBy, setMeasuredBy] = useState(initialJob?.measured_by ?? '');
  const [notes, setNotes] = useState(initialJob?.notes ?? '');
  const [sewingMachine, setSewingMachine] = useState(
    initialJob?.sewing_machine ?? false
  );
  const [extrasText, setExtrasText] = useState(
    (initialJob?.extras ?? []).join('\n')
  );
  const [windows, setWindows] = useState<WindowDraft[]>(() => {
    if (initialJob?.windows && initialJob.windows.length > 0) {
      return [...initialJob.windows]
        .sort((a, b) => a.position - b.position)
        .map((w) => ({
          id: w.id,
          localKey: w.id,
          position: String(w.position),
          location: w.location,
          type: w.type,
          width_text: w.width_text,
          length_text: w.length_text,
          curtain_yards: w.curtain_yards != null ? String(w.curtain_yards) : '',
          voile_yards: w.voile_yards != null ? String(w.voile_yards) : '',
          fabric_code: w.fabric_code ?? '',
          remarks: w.remarks ?? '',
        }));
    }
    return [makeEmptyWindow(1)];
  });

  const [importedFile, setImportedFile] = useState<File | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedJobId, setSavedJobId] = useState<string | null>(null);

  function addWindow() {
    const maxPos = windows.reduce((max, w) => {
      const n = Number.parseInt(w.position, 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    setWindows((prev) => [...prev, makeEmptyWindow(maxPos + 1)]);
  }

  function removeWindow(localKey: string) {
    setWindows((prev) => prev.filter((w) => w.localKey !== localKey));
  }

  function updateWindow(localKey: string, patch: Partial<WindowDraft>) {
    setWindows((prev) =>
      prev.map((w) => (w.localKey === localKey ? { ...w, ...patch } : w))
    );
  }

  async function handleFileImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportError(null);
    setImportNotice(null);
    setImporting(true);

    try {
      const lowerName = file.name.toLowerCase();
      const buffer = await file.arrayBuffer();

      if (lowerName.endsWith('.pdf')) {
        const extractedText = await extractPdfRowsText(buffer);
        if (!extractedText || extractedText.length < 10) {
          setImportError(
            'This PDF has no readable text (it appears to be a scan or photo). Please upload the Excel file or type the job in.'
          );
          setImporting(false);
          return;
        }

        const res = await fetch('/api/import/pdf', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: extractedText }),
        });

        const payload = await res.json();
        if (!res.ok) {
          setImportError(payload.error || 'Unable to parse PDF.');
          setImporting(false);
          return;
        }

        setClientName(
          payload.client?.trim() || clientNameFromFileName(file.name)
        );
        if (payload.measuredBy) setMeasuredBy(payload.measuredBy);
        if (payload.notes) setNotes(payload.notes);
        setSewingMachine(Boolean(payload.sewing));
        if (Array.isArray(payload.extras)) {
          setExtrasText(payload.extras.join('\n'));
        }

        const importedWindows: WindowDraft[] = (payload.windows ?? []).map(
          (
            w: {
              type: WindowType;
              room: string;
              width: string;
              length: string;
              curtainYd: number | null;
              voileYd: number | null;
              code: string;
            },
            idx: number
          ) => ({
            localKey: crypto.randomUUID(),
            position: String(idx + 1),
            location: w.room || `Window ${idx + 1}`,
            type: w.type === 'blind' ? 'blind' : 'curtain',
            width_text: w.width || '',
            length_text: w.length || '',
            curtain_yards:
              w.type === 'curtain' && w.curtainYd != null
                ? String(w.curtainYd)
                : '',
            voile_yards:
              w.type === 'curtain' && w.voileYd != null ? String(w.voileYd) : '',
            fabric_code: w.code || '',
            remarks: extractBracketRemarks(w.width, w.length),
          })
        );

        if (importedWindows.length > 0) {
          setWindows(importedWindows);
        }

        setImportedFile(file);
        setImportNotice(
          `Imported ${importedWindows.length} window(s) from "${file.name}". Please check every window and add address, phone, and install date before saving.`
        );
      } else if (
        lowerName.endsWith('.xlsx') ||
        lowerName.endsWith('.xls') ||
        lowerName.endsWith('.csv')
      ) {
        const parsed = parseSpreadsheetImport(buffer, file.name);
        if (parsed.clientName) setClientName(parsed.clientName);
        if (parsed.measuredBy) setMeasuredBy(parsed.measuredBy);
        if (parsed.notes) setNotes(parsed.notes);
        setSewingMachine(parsed.sewingMachine);
        if (parsed.extras.length > 0) {
          setExtrasText(parsed.extras.join('\n'));
        }

        const importedWindows: WindowDraft[] = parsed.windows.map((w) => ({
          localKey: crypto.randomUUID(),
          position: String(w.position),
          location: w.location,
          type: w.type,
          width_text: w.width_text,
          length_text: w.length_text,
          curtain_yards: w.curtain_yards != null ? String(w.curtain_yards) : '',
          voile_yards: w.voile_yards != null ? String(w.voile_yards) : '',
          fabric_code: w.fabric_code,
          remarks: w.remarks,
        }));

        if (importedWindows.length > 0) {
          setWindows(importedWindows);
        }

        setImportedFile(file);
        setImportNotice(
          `Imported ${importedWindows.length} window(s) from "${file.name}". Please check every window and add address, phone, and install date before saving.`
        );
      } else {
        setImportError(
          'Unsupported file type. Please choose a .xlsx, .xls, .csv, or .pdf file.'
        );
      }
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to read uploaded file.'
      );
    } finally {
      setImporting(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    const trimmedCode = code.trim();
    const trimmedClient = clientName.trim();
    if (!trimmedCode || !trimmedClient) {
      setSubmitError('Job code and client name are required.');
      return;
    }

    const extras = extrasText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const parsedInstallAt = fromDateTimeLocalAccra(installAtLocal);

    const normalizedWindows = windows.map((w, idx) => {
      const posNum = Number.parseInt(w.position, 10);
      const position = Number.isFinite(posNum) && posNum > 0 ? posNum : idx + 1;
      const curtainYd =
        w.type === 'curtain' && w.curtain_yards.trim() !== ''
          ? Number(w.curtain_yards)
          : null;
      const voileYd =
        w.type === 'curtain' && w.voile_yards.trim() !== ''
          ? Number(w.voile_yards)
          : null;
      const computedRemarks =
        w.remarks.trim() ||
        extractBracketRemarks(w.width_text, w.length_text) ||
        null;

      return {
        id: w.id,
        position,
        location: w.location.trim() || `Window ${position}`,
        type: w.type,
        width_text: w.width_text.trim(),
        length_text: w.length_text.trim(),
        curtain_yards:
          curtainYd != null && Number.isFinite(curtainYd) ? curtainYd : null,
        voile_yards:
          voileYd != null && Number.isFinite(voileYd) ? voileYd : null,
        fabric_code: w.fabric_code.trim() || null,
        remarks: computedRemarks,
      };
    });

    for (const w of normalizedWindows) {
      if (!w.width_text || !w.length_text) {
        setSubmitError(
          `Window #${w.position} (${w.location}) needs both width and length.`
        );
        return;
      }
    }

    setSaving(true);

    try {
      // Offline creation path
      if (mode === 'create' && typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueCreateJob({
          code: trimmedCode,
          client_name: trimmedClient,
          phone: phone.trim() || null,
          address: address.trim() || null,
          install_at: parsedInstallAt,
          measured_by: measuredBy.trim() || null,
          notes: notes.trim() || null,
          sewing_machine: sewingMachine,
          extras,
          created_by: profile.id,
          windows: normalizedWindows.map(({ id: _unused, ...rest }) => rest),
        });
        router.push('/');
        router.refresh();
        return;
      }

      if (mode === 'create') {
        const response = await fetch('/api/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: trimmedCode,
            client_name: trimmedClient,
            phone: phone.trim() || null,
            address: address.trim() || null,
            install_at: parsedInstallAt,
            measured_by: measuredBy.trim() || null,
            notes: notes.trim() || null,
            sewing_machine: sewingMachine,
            extras,
            windows: normalizedWindows,
          }),
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || 'Unable to create job.');
        }
        const insertedJob = result.job as JobWithRelations;
        setSavedJobId(insertedJob.id);

        if (importedFile) {
          const safeName = importedFile.name.replace(/[^\w.-]+/g, '_');
          const storagePath = `${insertedJob.id}/${Date.now()}-${safeName}`;
          const { storage } = getFirebaseClient();
          await uploadBytes(ref(storage, `job-files/${storagePath}`), importedFile, {
            contentType: importedFile.type || 'application/octet-stream',
          });
          const fileResponse = await fetch(`/api/jobs/${insertedJob.id}/files`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              storage_path: storagePath,
              file_name: importedFile.name,
              mime_type: importedFile.type || null,
            }),
          });
          const fileResult = await fileResponse.json();
          if (!fileResponse.ok) {
            throw new Error(fileResult.error || 'Unable to save uploaded file.');
          }
        }

        router.push(`/jobs/${insertedJob.id}`);
        router.refresh();
      } else if (initialJob) {
        const response = await fetch(`/api/jobs/${initialJob.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: trimmedCode,
            client_name: trimmedClient,
            phone: phone.trim() || null,
            address: address.trim() || null,
            install_at: parsedInstallAt,
            measured_by: measuredBy.trim() || null,
            notes: notes.trim() || null,
            sewing_machine: sewingMachine,
            extras,
            windows: normalizedWindows,
          }),
        });
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || 'Unable to update job.');
        }

        router.push(`/jobs/${initialJob.id}`);
        router.refresh();
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to save job.'
      );
      setSaving(false);
    }
  }

  return (
    <main className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <Link
          href={mode === 'edit' && initialJob ? `/jobs/${initialJob.id}` : '/'}
          className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 font-semibold text-sm"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </Link>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          {mode === 'create' ? 'New job' : `Edit ${initialJob?.code}`}
        </h1>
      </div>

      {/* Import Box */}
      {mode === 'create' && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <FileSpreadsheet className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Import measurement sheet (.xlsx, .xls, .csv, or .pdf)
          </div>
          <label className="min-h-[64px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 bg-slate-50 dark:bg-slate-950/60 px-4 py-4 flex flex-col sm:flex-row items-center justify-center gap-2 text-center cursor-pointer transition-colors">
            <Upload className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {importing
                ? 'Reading file...'
                : importedFile
                ? `Selected: ${importedFile.name} (tap to replace)`
                : 'Tap to upload Excel, CSV, or text-based PDF'}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv,.pdf"
              disabled={importing}
              onChange={handleFileImport}
              className="sr-only"
            />
          </label>

          {importNotice && (
            <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{importNotice}</span>
            </div>
          )}

          {importError && (
            <div
              role="alert"
              className="rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 px-3.5 py-2.5 text-sm text-amber-900 dark:text-amber-200 flex items-start gap-2 font-medium"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
              <span>{importError}</span>
            </div>
          )}
        </section>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Client & job details */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <h2 className="font-bold text-lg text-slate-900 dark:text-white">
            Client &amp; site details
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-semibold mb-1.5">
                Job code *
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                disabled={mode === 'edit'}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60 uppercase"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1.5">
                Client name *
              </label>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Dr Frank Adjiringanor Demargo"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1.5">
                Phone
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+233..."
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold mb-1.5">
                Measured by
              </label>
              <input
                type="text"
                value={measuredBy}
                onChange={(e) => setMeasuredBy(e.target.value)}
                placeholder="e.g. Habib"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold mb-1.5">
                Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Site address / landmark"
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold mb-1.5">
                Install date and time (Africa/Accra)
              </label>
              <input
                type="datetime-local"
                value={installAtLocal}
                onChange={(e) => setInstallAtLocal(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-sm font-semibold mb-1.5">
                Notes for installers
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Site instructions, motors/reels details, visit plan..."
                className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
        </section>

        {/* Windows */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-lg text-slate-900 dark:text-white">
              Windows ({windows.length})
            </h2>
            <button
              type="button"
              onClick={addWindow}
              className="min-h-[44px] px-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add window
            </button>
          </div>

          {windows.map((w, idx) => (
            <div
              key={w.localKey}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  Window #{idx + 1}
                </span>
                {windows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeWindow(w.localKey)}
                    className="min-h-[40px] px-3 rounded-xl text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 text-sm font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Sr No.
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={w.position}
                    onChange={(e) =>
                      updateWindow(w.localKey, { position: e.target.value })
                    }
                    className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div className="col-span-1 sm:col-span-3">
                  <label className="block text-xs font-semibold mb-1">
                    Type
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['curtain', 'blind'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => updateWindow(w.localKey, { type: t })}
                        className={`min-h-[46px] rounded-xl font-semibold text-sm border capitalize cursor-pointer ${
                          w.type === t
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="col-span-2 sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">
                    Location *
                  </label>
                  <input
                    type="text"
                    required
                    value={w.location}
                    onChange={(e) =>
                      updateWindow(w.localKey, { location: e.target.value })
                    }
                    placeholder="e.g. Hall"
                    className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Width (cm) *
                  </label>
                  <input
                    type="text"
                    required
                    value={w.width_text}
                    onChange={(e) =>
                      updateWindow(w.localKey, { width_text: e.target.value })
                    }
                    placeholder="370cm"
                    className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1">
                    Length (cm) *
                  </label>
                  <input
                    type="text"
                    required
                    value={w.length_text}
                    onChange={(e) =>
                      updateWindow(w.localKey, { length_text: e.target.value })
                    }
                    placeholder="735cm (automation)"
                    className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                {w.type === 'curtain' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        Curtain fabric (yards)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={w.curtain_yards}
                        onChange={(e) =>
                          updateWindow(w.localKey, {
                            curtain_yards: e.target.value,
                          })
                        }
                        placeholder="42.5"
                        className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">
                        Voile (yards)
                      </label>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={w.voile_yards}
                        onChange={(e) =>
                          updateWindow(w.localKey, {
                            voile_yards: e.target.value,
                          })
                        }
                        placeholder="42.5"
                        className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </>
                )}

                <div className={w.type === 'curtain' ? 'col-span-2' : 'col-span-2 sm:col-span-4'}>
                  <label className="block text-xs font-semibold mb-1">
                    Fabric code
                  </label>
                  <input
                    type="text"
                    value={w.fabric_code}
                    onChange={(e) =>
                      updateWindow(w.localKey, { fabric_code: e.target.value })
                    }
                    placeholder={w.type === 'curtain' ? 'e.g. 2100-5' : 'e.g. GS-26'}
                    className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Equipment & extras */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
          <label className="min-h-[48px] flex items-center gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={sewingMachine}
              onChange={(e) => setSewingMachine(e.target.checked)}
              className="h-6 w-6 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="font-semibold text-slate-900 dark:text-white">
              Sewing machine needed on site
            </span>
          </label>

          <div>
            <label className="block text-sm font-semibold mb-1.5">
              Other items to pack (one per line)
            </label>
            <textarea
              rows={3}
              value={extrasText}
              onChange={(e) => setExtrasText(e.target.value)}
              placeholder={'Scaffold to site\nExtension cord'}
              className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </section>

        {submitError && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 px-4 py-3 text-sm font-medium text-red-800 dark:text-red-200"
          >
            {submitError}
          </div>
        )}
        {savedJobId && (
          <Link
            href={`/jobs/${savedJobId}`}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-indigo-600 px-4 font-semibold text-white"
          >
            Open saved job
          </Link>
        )}

        <button
          type="submit"
          disabled={saving || Boolean(savedJobId)}
          className="w-full min-h-[54px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-base inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer"
        >
          <Send className="h-5 w-5" />
          {saving
            ? 'Saving...'
            : savedJobId
            ? 'Job already saved'
            : mode === 'create'
            ? 'Send to estimators'
            : 'Save changes'}
        </button>
      </form>
    </main>
  );
}
