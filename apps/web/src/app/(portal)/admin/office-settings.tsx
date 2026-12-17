"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  type AttendanceSettingsInput,
  createSite,
  runAutoPunchOut,
  type SiteInput,
  updateAttendanceSettings,
  updateSite,
} from "./actions";
import type { AdminSite } from "./admin-client";

export interface AttendanceSettingsView {
  enabled: boolean;
  time: string;
  timeZone: string;
  overtimeMode?: "daily" | "weekly";
  overtimeWeeklyCapMinutes?: number;
  updatedAt: string | null;
  updatedByName: string | null;
}

const FIELD =
  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500";

const TIME_ZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

function numberFrom(form: FormData, key: string): number {
  return Number(String(form.get(key) ?? "").trim());
}

function SiteFields({ site }: { site?: AdminSite }) {
  const [lat, setLat] = useState(site?.lat !== undefined ? String(site.lat) : "");
  const [lng, setLng] = useState(site?.lng !== undefined ? String(site.lng) : "");
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  function handleUseCurrentLocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoStatus("Browser location is not supported.");
      return;
    }
    setLocating(true);
    setGeoStatus(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setGeoStatus(`Filled (±${Math.round(pos.coords.accuracy)} m).`);
        setLocating(false);
      },
      (err) => {
        setGeoStatus(err.message || "Could not get browser location.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  return (
    <>
      <label className="text-xs text-slate-400 sm:col-span-2">
        Office name
        <input
          name="name"
          required
          maxLength={120}
          defaultValue={site?.name ?? ""}
          placeholder="HQ — Bengaluru"
          className={FIELD}
        />
      </label>
      <label className="text-xs text-slate-400">
        Latitude
        <input
          name="lat"
          type="number"
          step="0.000001"
          min={-90}
          max={90}
          required
          value={lat}
          onChange={(e) => setLat(e.target.value)}
          placeholder="12.971599"
          className={FIELD}
        />
      </label>
      <label className="text-xs text-slate-400">
        Longitude
        <input
          name="lng"
          type="number"
          step="0.000001"
          min={-180}
          max={180}
          required
          value={lng}
          onChange={(e) => setLng(e.target.value)}
          placeholder="77.594566"
          className={FIELD}
        />
      </label>
      <label className="text-xs text-slate-400">
        Punch radius (m)
        <input
          name="radiusMeters"
          type="number"
          min={10}
          max={30}
          step={1}
          required
          defaultValue={site?.radiusMeters ?? 20}
          className={FIELD}
        />
        <span className="mt-1 block text-[11px] text-slate-500">Allowed 10-30 m.</span>
      </label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={locating}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300 disabled:opacity-60"
        >
          {locating ? "Locating…" : "Use my current location"}
        </button>
        {geoStatus ? <span className="text-xs text-slate-400">{geoStatus}</span> : null}
      </div>
    </>
  );
}

export function OfficeSettings({
  sites,
  settings,
  canRun,
  section = "all",
}: {
  sites: AdminSite[];
  settings: AttendanceSettingsView;
  canRun: boolean;
  section?: "all" | "locations" | "automation";
}) {
  const router = useRouter();
  const [createFormKey, setCreateFormKey] = useState(0);
  const [creating, startCreate] = useTransition();
  const [createError, setCreateError] = useState<string | null>(null);
  const [createOk, setCreateOk] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [editError, setEditError] = useState<string | null>(null);

  const [savingSettings, startSaveSettings] = useTransition();
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsOk, setSettingsOk] = useState<string | null>(null);
  const [running, startRun] = useTransition();
  const [runMessage, setRunMessage] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  function onCreate(form: FormData) {
    setCreateError(null);
    setCreateOk(null);
    const input: SiteInput = {
      name: String(form.get("name") ?? ""),
      lat: numberFrom(form, "lat"),
      lng: numberFrom(form, "lng"),
      radiusMeters: numberFrom(form, "radiusMeters"),
      active: true,
    };
    if (!Number.isFinite(input.lat) || !Number.isFinite(input.lng)) {
      setCreateError("Latitude and longitude are required.");
      return;
    }
    startCreate(async () => {
      const result = await createSite(input);
      if (result.ok) {
        setCreateOk("Office location created.");
        setCreateFormKey((k) => k + 1);
        router.refresh();
      } else {
        setCreateError(result.message ?? "Could not create the office location.");
      }
    });
  }

  function onSave(site: AdminSite, form: FormData) {
    setEditError(null);
    const input: SiteInput = {
      name: String(form.get("name") ?? ""),
      lat: numberFrom(form, "lat"),
      lng: numberFrom(form, "lng"),
      radiusMeters: numberFrom(form, "radiusMeters"),
      active: form.get("active") === "on",
    };
    startSave(async () => {
      const result = await updateSite(site.id, input);
      if (result.ok) {
        setEditingId(null);
        router.refresh();
      } else {
        setEditError(result.message ?? "Could not save the office location.");
      }
    });
  }

  function onSaveSettings(form: FormData) {
    setSettingsError(null);
    setSettingsOk(null);
    const overtimeModeRaw = String(form.get("overtimeMode") ?? settings.overtimeMode ?? "daily");
    const capRaw = Number(
      form.get("overtimeWeeklyCapMinutes") ?? settings.overtimeWeeklyCapMinutes ?? 2880,
    );
    const input: AttendanceSettingsInput = {
      enabled: form.get("enabled") === "on",
      time: String(form.get("time") ?? ""),
      timeZone: String(form.get("timeZone") ?? "").trim(),
      overtimeMode: overtimeModeRaw === "weekly" ? "weekly" : "daily",
      overtimeWeeklyCapMinutes: Number.isFinite(capRaw) ? capRaw : 2880,
    };
    startSaveSettings(async () => {
      const result = await updateAttendanceSettings(input);
      if (result.ok) {
        setSettingsOk("Attendance automation saved.");
        router.refresh();
      } else {
        setSettingsError(result.message ?? "Could not save attendance automation.");
      }
    });
  }

  function onRun() {
    setRunError(null);
    setRunMessage(null);
    startRun(async () => {
      const result = await runAutoPunchOut();
      if (result.ok) {
        setRunMessage(result.message ?? "Auto punch-out ran.");
        router.refresh();
      } else {
        setRunError(result.message ?? "Could not run auto punch-out.");
      }
    });
  }

  return (
    <div className="space-y-8">
      {section === "all" || section === "locations" ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Office locations</h2>
              <p className="mt-1 text-xs text-slate-400">
                Employees can only punch in or out within the radius of the office they are assigned
                to. A punch outside it is refused at step-up, before the event is written.
              </p>
            </div>
            <span className="text-xs text-slate-500">{sites.length} location(s)</span>
          </div>

          <div className="mt-4 space-y-3">
            {sites.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-6 text-center text-sm text-slate-500">
                No office locations yet. Add one below before assigning sites to employees.
              </p>
            ) : (
              sites.map((site) => (
                <div key={site.id} className="rounded-lg border border-slate-800 bg-slate-950/40">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-200">
                        {site.name}
                        {!site.active ? (
                          <span className="ml-2 rounded bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-300">
                            inactive
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-slate-500">
                        {site.lat.toFixed(6)}, {site.lng.toFixed(6)} · {site.radiusMeters} m ·{" "}
                        {site.employeeCount} employee(s)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditError(null);
                        setEditingId(editingId === site.id ? null : site.id);
                      }}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-emerald-500/60 hover:text-emerald-300"
                    >
                      {editingId === site.id ? "Close" : "Edit"}
                    </button>
                  </div>

                  {editingId === site.id ? (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        onSave(site, new FormData(event.currentTarget));
                      }}
                      className="grid gap-3 border-t border-slate-800 px-4 py-4 sm:grid-cols-4"
                    >
                      <SiteFields site={site} />
                      <label className="flex items-center gap-2 text-xs text-slate-400 sm:col-span-2">
                        <input
                          name="active"
                          type="checkbox"
                          defaultChecked={site.active}
                          className="h-4 w-4 rounded border-slate-600 bg-slate-950"
                        />
                        Active — employees assigned here may punch
                      </label>
                      <div className="flex items-end gap-2 sm:col-span-2">
                        <button
                          type="submit"
                          disabled={saving}
                          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                        >
                          {saving ? "Saving…" : "Save office"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:border-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                      {editError ? (
                        <p className="text-sm text-rose-300 sm:col-span-4">{editError}</p>
                      ) : null}
                    </form>
                  ) : null}
                </div>
              ))
            )}
          </div>

          <form
            key={createFormKey}
            onSubmit={(event) => {
              event.preventDefault();
              onCreate(new FormData(event.currentTarget));
            }}
            className="mt-5 grid gap-3 border-t border-slate-800 pt-5 sm:grid-cols-4"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 sm:col-span-4">
              Add a location
            </p>
            <SiteFields />
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={creating}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {creating ? "Creating…" : "Create office"}
              </button>
            </div>
            {createError ? (
              <p className="text-sm text-rose-300 sm:col-span-4">{createError}</p>
            ) : null}
            {createOk ? <p className="text-sm text-emerald-300 sm:col-span-4">{createOk}</p> : null}
          </form>
        </section>
      ) : null}

      {section === "all" || section === "automation" ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="text-sm font-semibold">Attendance automation</h2>
          <p className="mt-1 text-xs text-slate-400">
            At the closing time the server appends an OUT event to every session still open from the
            last 7 days. It runs at AAL1 with source <code>auto_punch_out</code>, on the same hash
            chain as a normal punch, and is idempotent per day.
          </p>

          <form
            key={createFormKey}
            onSubmit={(event) => {
              event.preventDefault();
              onSaveSettings(new FormData(event.currentTarget));
            }}
            className="mt-4 grid gap-3 sm:grid-cols-4"
          >
            <label className="flex items-center gap-2 text-xs text-slate-400 sm:col-span-4">
              <input
                name="enabled"
                type="checkbox"
                defaultChecked={settings.enabled}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950"
              />
              Enable automatic punch-out
            </label>
            <label className="text-xs text-slate-400">
              Closing time
              <input
                name="time"
                type="time"
                required
                defaultValue={settings.time}
                className={FIELD}
              />
            </label>
            <label className="text-xs text-slate-400 sm:col-span-2">
              Time zone
              <input
                name="timeZone"
                required
                list="tz-options"
                defaultValue={settings.timeZone}
                className={FIELD}
              />
              <datalist id="tz-options">
                {TIME_ZONES.map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
              <span className="mt-1 block text-[11px] text-slate-500">
                An IANA zone, e.g. Asia/Kolkata. The time is wall-clock in this zone.
              </span>
            </label>
            <label className="text-xs text-slate-400">
              Overtime mode
              <select
                name="overtimeMode"
                defaultValue={settings.overtimeMode ?? "daily"}
                className={FIELD}
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Weekly cap (min)
              <input
                name="overtimeWeeklyCapMinutes"
                type="number"
                min={600}
                max={6000}
                defaultValue={settings.overtimeWeeklyCapMinutes ?? 2880}
                className={FIELD}
              />
            </label>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {savingSettings ? "Saving…" : "Save automation"}
              </button>
            </div>
            {settingsError ? (
              <p className="text-sm text-rose-300 sm:col-span-4">{settingsError}</p>
            ) : null}
            {settingsOk ? (
              <p className="text-sm text-emerald-300 sm:col-span-4">{settingsOk}</p>
            ) : null}
          </form>

          <p className="mt-3 text-xs text-slate-500" suppressHydrationWarning>
            {settings.updatedAt
              ? `Last changed ${new Intl.DateTimeFormat("en-IN", {
                  timeZone: settings.timeZone || "UTC",
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(settings.updatedAt))} (${settings.timeZone || "UTC"})${
                  settings.updatedByName ? ` by ${settings.updatedByName}` : ""
                }.`
              : "Using defaults: disabled, 18:30 UTC."}
          </p>

          {canRun ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={onRun}
                disabled={running || !settings.enabled}
                className="rounded-lg border border-emerald-500/40 px-4 py-2 text-sm font-medium text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-50"
              >
                {running ? "Running…" : "Run now"}
              </button>
              <span className="text-xs text-slate-500">
                Super admin only. Saves the OUT events immediately; a second run adds nothing.
              </span>
            </div>
          ) : null}
          {runMessage ? <p className="mt-2 text-sm text-emerald-300">{runMessage}</p> : null}
          {runError ? <p className="mt-2 text-sm text-rose-300">{runError}</p> : null}
        </section>
      ) : null}
    </div>
  );
}
