'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, QrCode, X } from 'lucide-react';

interface JobQrModalProps {
  open: boolean;
  onClose: () => void;
  jobId: string;
  jobCode: string;
  clientName: string;
}

export function JobQrModal({
  open,
  onClose,
  jobId,
  jobCode,
  clientName,
}: JobQrModalProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setDataUrl('');
    setQrError(null);
    const jobUrl = new URL(
      `/jobs/${encodeURIComponent(jobId)}`,
      window.location.origin
    ).toString();
    QRCode.toDataURL(jobUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch((error: unknown) => {
        if (active) {
          setQrError(
            error instanceof Error
              ? error.message
              : 'Unable to generate the job QR code.'
          );
        }
      });

    return () => {
      active = false;
    };
  }, [open, jobId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Job QR code"
    >
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-lg text-slate-900 dark:text-white">
            <QrCode className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            Job QR Code
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="min-h-[44px] min-w-[44px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div
          id="printable-qr-area"
          className="rounded-xl bg-white p-5 flex flex-col items-center justify-center text-center border border-slate-200"
        >
          {dataUrl && (
            <img
              src={dataUrl}
              alt={`QR code for ${jobCode}`}
              className="w-56 h-56 object-contain"
            />
          )}
          <div className="mt-2 text-2xl font-extrabold tracking-wide text-slate-900">
            {jobCode}
          </div>
          <div className="text-sm font-medium text-slate-600">{clientName}</div>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-400">
          Scan with your phone camera to open this job. Sign-in is required.
        </p>
        {qrError && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">
            {qrError}
          </p>
        )}
        <button
          type="button"
          onClick={() => window.print()}
          disabled={!dataUrl}
          className="w-full min-h-[48px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Printer className="h-5 w-5" />
          Print QR code
        </button>
      </div>
    </div>
  );
}
