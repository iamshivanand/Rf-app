"use client";

import { type ReactNode, useState } from "react";

type AdminTabId = "employees" | "locations" | "workforce" | "automation";

export function AdminTabs({
  employeesCount,
  sitesCount,
  employeesPanel,
  locationsPanel,
  workforcePanel,
  automationPanel,
}: {
  employeesCount: number;
  sitesCount: number;
  employeesPanel: ReactNode;
  locationsPanel: ReactNode;
  workforcePanel: ReactNode;
  automationPanel: ReactNode;
}) {
  const [tab, setTab] = useState<AdminTabId>("employees");

  const tabs: Array<{ id: AdminTabId; label: string }> = [
    { id: "employees", label: `Employees (${employeesCount})` },
    { id: "locations", label: `Office locations (${sitesCount})` },
    { id: "workforce", label: "Shifts & holidays" },
    { id: "automation", label: "Automation" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                active
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "employees" ? employeesPanel : null}
      {tab === "locations" ? locationsPanel : null}
      {tab === "workforce" ? workforcePanel : null}
      {tab === "automation" ? automationPanel : null}
    </div>
  );
}
