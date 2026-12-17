"use client";

import { useState, useTransition } from "react";
import { cancelLeavePortal } from "./actions";

export function CancelLeaveButton({ requestId }: { requestId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onCancel() {
    if (!window.confirm("Cancel this pending leave request?")) return;
    setError(null);
    startTransition(async () => {
      const res = await cancelLeavePortal(requestId);
      if (!res.ok) setError(res.message ?? "Could not cancel.");
    });
  }

  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={onCancel}
        disabled={pending}
        className="rounded border border-rose-500/40 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-60"
      >
        {pending ? "Cancelling…" : "Cancel"}
      </button>
      {error ? <p className="mt-1 text-[11px] text-rose-300">{error}</p> : null}
    </div>
  );
}
