"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type ApplyLeaveInput, applyLeave } from "./actions";

export interface PortalLeaveType {
  id: string;
  code: string;
  name: string;
  annualQuotaDays: number;
  requiresApproval: boolean;
}

export interface PortalLeaveBalance {
  code: string;
  availableDays: number;
  entitledDays: number;
}

const FIELD =
  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500";

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** RFC 4122 v4 id, used as the API idempotency key for this submission. */
function newRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function dayCount(fromDate: string, toDate: string, halfDay: boolean): number {
  if (halfDay) return 0.5;
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.round((to - from) / 86_400_000) + 1;
}

/**
 * Employee self-service leave application for the browser.
 *
 * Submitting here is the AAL1 portal channel: the API records no biometric
 * evidence, keeps the actor in the audit log, and still sends the request to a
 * manager/HR decision. The mobile app remains the AAL2 path.
 */
export function ApplyLeaveForm({
  types,
  balances,
}: {
  types: PortalLeaveType[];
  balances: PortalLeaveBalance[];
}) {
  const router = useRouter();
  const [type, setType] = useState(types[0]?.code ?? "casual");
  const [fromDate, setFromDate] = useState(today());
  const [toDate, setToDate] = useState(today());
  const [halfDay, setHalfDay] = useState(false);
  const [reason, setReason] = useState("");
  const [clientRequestId, setClientRequestId] = useState(newRequestId);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const days = dayCount(fromDate, toDate, halfDay);
  const selectedBalance = balances.find((balance) => balance.code === type);

  function submit() {
    setError(null);
    setNotice(null);

    if (reason.trim().length < 5) {
      setError("Add a short reason (at least 5 characters).");
      return;
    }
    if (toDate < fromDate) {
      setError("The end date cannot be before the start date.");
      return;
    }
    if (halfDay && fromDate !== toDate) {
      setError("A half day must start and end on the same date.");
      return;
    }
    if (days <= 0) {
      setError("Choose a valid date range.");
      return;
    }

    const input: ApplyLeaveInput = {
      type,
      fromDate,
      toDate,
      halfDay,
      reason: reason.trim(),
      clientRequestId,
    };

    startTransition(async () => {
      const result = await applyLeave(input);
      if (result.ok) {
        setNotice(`Request submitted for ${days} day(s); it is waiting for a decision.`);
        setReason("");
        setClientRequestId(newRequestId());
        router.refresh();
      } else {
        setError(result.message ?? "The leave request was not saved.");
      }
    });
  }

  if (types.length === 0) {
    return (
      <p className="rounded-xl border border-slate-800 bg-slate-900/50 px-5 py-8 text-center text-sm text-slate-500">
        No leave types are configured for your organisation.
      </p>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="rounded-xl border border-slate-800 bg-slate-900/50 p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Apply for leave</h2>
          <p className="mt-1 text-xs text-slate-400">
            Submitted with your signed-in account and a written reason, then routed to your manager
            or HR. Applying in the mobile app additionally proves fingerprint, selfie and location.
          </p>
        </div>
        <span className="rounded bg-slate-800 px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Portal · AAL1
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        <label className="text-xs text-slate-400 sm:col-span-2">
          Leave type
          <select value={type} onChange={(event) => setType(event.target.value)} className={FIELD}>
            {types.map((option) => (
              <option key={option.id} value={option.code}>
                {option.name}
                {option.requiresApproval ? "" : " (auto-approved)"}
              </option>
            ))}
          </select>
          {selectedBalance ? (
            <span className="mt-1 block text-[11px] text-slate-500">
              {selectedBalance.entitledDays > 0
                ? `${selectedBalance.availableDays} of ${selectedBalance.entitledDays} day(s) available`
                : "No annual cap for this type"}
            </span>
          ) : null}
        </label>

        <label className="text-xs text-slate-400">
          From
          <input
            type="date"
            value={fromDate}
            onChange={(event) => {
              setFromDate(event.target.value);
              if (halfDay) setToDate(event.target.value);
            }}
            required
            className={FIELD}
          />
        </label>

        <label className="text-xs text-slate-400">
          To
          <input
            type="date"
            value={halfDay ? fromDate : toDate}
            min={fromDate}
            onChange={(event) => setToDate(event.target.value)}
            disabled={halfDay}
            required
            className={`${FIELD} disabled:opacity-60`}
          />
        </label>

        <label className="flex items-center gap-2 text-xs text-slate-400 sm:col-span-2">
          <input
            type="checkbox"
            checked={halfDay}
            onChange={(event) => {
              setHalfDay(event.target.checked);
              if (event.target.checked) setToDate(fromDate);
            }}
            className="h-4 w-4 rounded border-slate-600 bg-slate-950"
          />
          Half day (same date only)
        </label>

        <label className="text-xs text-slate-400 sm:col-span-4">
          Reason
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Family event"
            maxLength={1000}
            rows={3}
            required
            className={`${FIELD} resize-y`}
          />
        </label>

        <div className="flex items-center justify-between sm:col-span-4">
          <p className="text-xs text-slate-400">
            Requested <span className="font-semibold text-slate-200">{days} day(s)</span>
          </p>
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            {pending ? "Submitting…" : "Submit request"}
          </button>
        </div>

        {error ? <p className="text-sm text-rose-300 sm:col-span-4">{error}</p> : null}
        {notice ? <p className="text-sm text-emerald-300 sm:col-span-4">{notice}</p> : null}
      </div>
    </form>
  );
}
