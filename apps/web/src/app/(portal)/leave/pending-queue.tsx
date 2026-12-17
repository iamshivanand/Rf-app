"use client";

import { useState } from "react";
import { DecisionForm } from "./decision-form";

export interface PendingLeaveItem {
  id: string;
  typeName: string;
  employeeCode?: string;
  employeeName?: string;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  days: number;
  reason: string;
  approvalStage: "manager" | "hr" | "done";
  managerNote: string | null;
  canDecide: boolean;
}

function formatRange(request: PendingLeaveItem): string {
  if (request.fromDate === request.toDate) {
    return `${request.fromDate}${request.halfDay ? " · half day" : ""}`;
  }
  return `${request.fromDate} → ${request.toDate}`;
}

export function PendingLeaveQueue({
  pending,
  canDecide,
}: {
  pending: PendingLeaveItem[];
  canDecide: boolean;
}) {
  const [banner, setBanner] = useState<string | null>(null);

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800">
      <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3">
        <h2 className="text-sm font-semibold">Awaiting decision</h2>
        <span className="text-xs text-slate-500">{pending.length}</span>
      </div>
      {banner ? (
        <div className="flex items-center justify-between gap-3 border-b border-emerald-500/30 bg-emerald-500/10 px-5 py-2.5 text-xs text-emerald-200">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-emerald-300/80 hover:text-emerald-200"
          >
            Dismiss
          </button>
        </div>
      ) : null}
      <ul className="divide-y divide-slate-800">
        {pending.length === 0 ? (
          <li className="px-5 py-8 text-center text-sm text-slate-500">
            Nothing is waiting for a decision.
          </li>
        ) : (
          pending.map((request) => (
            <li
              key={request.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
            >
              <div>
                <p className="text-sm font-medium text-slate-200">
                  {request.employeeName ?? "Employee"}
                  <span className="ml-2 text-xs font-normal text-slate-500">
                    {request.employeeCode ?? ""}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {request.typeName} · {formatRange(request)} · {request.days} day(s) ·{" "}
                  {request.reason}
                </p>
                {request.managerNote ? (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Manager note: {request.managerNote}
                  </p>
                ) : null}
              </div>
              {request.canDecide ? (
                <DecisionForm
                  requestId={request.id}
                  onDecided={(summary) =>
                    setBanner(
                      `${summary} (${request.employeeName ?? "Employee"} · ${request.typeName})`,
                    )
                  }
                />
              ) : (
                <span className="rounded-md bg-slate-800 px-2 py-1 text-xs font-medium text-slate-400">
                  {request.approvalStage === "manager" ? "With the reporting manager" : "With HR"}
                </span>
              )}
            </li>
          ))
        )}
      </ul>
      <p className="border-t border-slate-800 px-5 py-3 text-xs text-slate-500">
        {canDecide
          ? "Requests move through two tiers: the reporting manager first, then HR. Portal decisions are recorded with your note and account in the audit log; the mobile app keeps the biometric (AAL2) path."
          : "Oversight roles (auditors and regional directors) can view pending requests; deciding needs the manager or HR role."}
      </p>
    </section>
  );
}
