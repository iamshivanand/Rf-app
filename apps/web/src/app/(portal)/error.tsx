"use client";

export default function PortalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-6">
        <h2 className="text-lg font-semibold text-rose-200">Something went wrong</h2>
        <p className="mt-1 text-sm text-rose-200/80">{error.message || "Unexpected error"}</p>
        <button
          type="button"
          onClick={() => reset()}
          className="mt-4 rounded-lg border border-rose-400/40 px-3 py-1.5 text-sm font-medium text-rose-100 hover:bg-rose-500/20"
        >
          Try again
        </button>
      </div>
    </div>
  );
}
