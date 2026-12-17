"use client";

import { useState, useTransition } from "react";
import { decideRegularisation } from "./actions";

/**
 * Approve/reject controls for one pending correction. The note is mandatory on
 * the server too, and the same text ends up in the audit log.
 */
export function RegularisationDecisionForm({
  requestId,
  onDecided,
}: {
  requestId: string;
  onDecided?: (summary: string) => void;
}) {
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function submit(decision: "approve" | "reject") {
    setError(null);
    startTransition(async () => {
      const result = await decideRegularisation(requestId, decision, note);
      if (result.ok) {
        const label = decision === "approve" ? "Approved" : "Rejected";
        setDone(label);
        onDecided?.(
          decision === "approve"
            ? "Attendance correction approved."
            : "Attendance correction rejected.",
        );
      } else {
        setError(result.message ?? "The decision was not recorded.");
      }
    });
  }

  if (done) {
    return <span className="text-xs font-medium text-emerald-300">{done}</span>;
  }

  return (
    <div className="w-full max-w-md">
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Reason for the decision…"
          maxLength={500}
          className="min-w-52 flex-1 rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-emerald-500"
        />
        <button
          type="button"
          onClick={() => submit("approve")}
          disabled={pending}
          className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
        >
          Approve
        </button>
        <button
          type="button"
          onClick={() => submit("reject")}
          disabled={pending}
          className="rounded-lg border border-rose-500/50 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/10 disabled:opacity-60"
        >
          Reject
        </button>
      </div>
      {error ? <p className="mt-1 text-xs text-rose-300">{error}</p> : null}
    </div>
  );
}
