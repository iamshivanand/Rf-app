"use client";

import { useState } from "react";
import { RegularisationDecisionForm } from "./decision-form";

export interface PendingRegularisationItem {
  id: string;
  employeeCode?: string;
  employeeName?: string;
  workDate: string;
  inTime: string | null;
  outTime: string | null;
  reason: string;
  canDecide: boolean;
}

function formatWindow(request: PendingRegularisationItem): string {
  if (request.inTime && request.outTime) return `${request.inTime} – ${request.outTime}`;
  return request.inTime ? `IN ${request.inTime}` : `OUT ${request.outTime}`;
}

export function PendingRegularisationQueue({ pending }: { pending: PendingRegularisationItem[] }) {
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
                  {request.workDate} · {formatWindow(request)} · {request.reason}
                </p>
              </div>
              {request.canDecide ? (
                <RegularisationDecisionForm
                  requestId={request.id}
                  onDecided={(summary) =>
                    setBanner(
                      `${summary} (${request.employeeName ?? "Employee"} · ${request.workDate})`,
                    )
                  }
                />
              ) : (
                <span className="text-xs text-slate-500">Outside your team</span>
              )}
            </li>
          ))
        )}
      </ul>
    </section>
  );
}
