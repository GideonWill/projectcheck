'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-slate-100 dark:bg-slate-950">
      <div className="max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900 p-6 space-y-4 shadow-sm">
        <h1 className="text-lg font-bold text-red-700 dark:text-red-300">
          Something went wrong
        </h1>
        <p className="text-sm text-slate-700 dark:text-slate-300">
          {error.message || 'An unexpected error occurred.'}
        </p>
        <button
          type="button"
          onClick={reset}
          className="min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white font-semibold text-sm cursor-pointer"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
