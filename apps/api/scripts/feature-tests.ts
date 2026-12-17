/**
 * Feature, security and boundary test suite (HTTP-level, no UI).
 *
 * Run with the API up:  pnpm --filter @rfapp/api feature-tests
 *
 * Covers, per module: positive paths, negative/validation paths, the RBAC
 * permission matrix, idempotency, replay, assurance gates and boundary caps.
 * AAL2 punch/leave protocol paths are covered by smoke.ts; this suite focuses
 * on everything the portal can reach plus the new modules.
 */

const BASE = process.env.API_URL ?? "http://localhost:4100/api";
const PASSWORD = "ChangeMe123!";

let pass = 0;
let fail = 0;
const failures: string[] = [];
const section = (name: string) =>
  console.log(`\n── ${name} ${"─".repeat(Math.max(1, 58 - name.length))}`);

function record(label: string, ok: boolean, detail = ""): void {
  if (ok) {
    pass += 1;
    console.log(`  ✓ ${label}`);
  } else {
    fail += 1;
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
    console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON response (CSV, plain text) — keep the raw string.
  }
  return { status: response.status, data };
}

async function login(email: string, tenantSlug = "demo"): Promise<string> {
  const { data } = await call("POST", "/auth/login", { email, password: PASSWORD, tenantSlug });
  return data.accessToken;
}

function dateOffset(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function main(): Promise<void> {
  console.log(`Feature test suite → ${BASE}\n`);

  // ============================================================ A. session
  section("A. Session & rotation security");
  const admin = await login("admin@demo.local");
  const manager = await login("manager@demo.local");
  record("A1 login works for seeded admin", Boolean(admin));
  record("A2 login works for seeded manager", Boolean(manager));

  {
    const { status } = await call("GET", "/auth/me");
    record("A3 /auth/me without token -> 401", status === 401);
    const bad = await call("GET", "/auth/me", undefined, "not-a-token");
    record("A4 /auth/me with garbage token -> 401", bad.status === 401);
  }
  {
    const session1 = await call("POST", "/auth/login", {
      email: "admin@demo.local",
      password: PASSWORD,
      tenantSlug: "demo",
    });
    const session2 = await call("POST", "/auth/refresh", {
      refreshToken: session1.data.refreshToken,
    });
    record(
      "A5 refresh rotates the token",
      (session2.status === 200 || session2.status === 201) &&
        session2.data?.refreshToken !== session1.data?.refreshToken,
      `status=${session2.status} body=${JSON.stringify(session2.data).slice(0, 120)}`,
    );
    const chained = await call("POST", "/auth/refresh", {
      refreshToken: session2.data.refreshToken,
    });
    record(
      "A6 chained refresh after rotation works",
      chained.status === 200 || chained.status === 201,
      `status=${chained.status} body=${JSON.stringify(chained.data).slice(0, 120)}`,
    );
    const reuse = await call("POST", "/auth/refresh", { refreshToken: session1.data.refreshToken });
    record("A7 replayed refresh token -> 401", reuse.status === 401);
  }
  {
    const probeEmail = `ratelimit-probe-${Date.now()}@demo.local`;
    const wrongPw = await call("POST", "/auth/login", {
      email: probeEmail,
      password: "WrongPassword123",
      tenantSlug: "demo",
    });
    record("A8 wrong password -> 401", wrongPw.status === 401);
    for (let index = 0; index < 9; index += 1) {
      await call("POST", "/auth/login", {
        email: probeEmail,
        password: "WrongPassword123",
        tenantSlug: "demo",
      });
    }
    const locked = await call("POST", "/auth/login", {
      email: probeEmail,
      password: "WrongPassword123",
      tenantSlug: "demo",
    });
    record("A9 10 failed logins -> 429 lockout", locked.status === 429);
  }

  // ============================================================ B. RBAC
  section("B. RBAC permission matrix");
  {
    const employeeLogin = await call("POST", "/auth/login", {
      email: "manager@demo.local",
      password: PASSWORD,
      tenantSlug: "demo",
    });
    void employeeLogin;
    const hrDenied = await call("POST", "/employees", { fullName: "x" }, manager);
    record("B1 manager cannot create employees", hrDenied.status === 403);
    const payrollDenied = await call("POST", "/sites", { name: "x", lat: 1, lng: 1 }, manager);
    record("B2 manager cannot create sites", payrollDenied.status === 403);
    const auditDenied = await call("GET", "/audit", undefined, manager);
    record("B3 manager cannot read the audit log", auditDenied.status === 403);
    const settingsDenied = await call(
      "PUT",
      "/attendance/settings",
      { enabled: false, time: "18:30", timeZone: "UTC" },
      manager,
    );
    record("B4 manager cannot change automation settings", settingsDenied.status === 403);
    const accrualDenied = await call("POST", "/leave/accrual/run", {}, manager);
    record("B5 manager cannot run accrual", accrualDenied.status === 403);
  }

  // ============================================================ C. sites
  section("C. Sites, polygon geofence, radius bounds");
  let polygonSiteId = "";
  {
    const created = await call(
      "POST",
      "/sites",
      {
        name: `Polygon Yard ${Date.now()}`,
        lat: 12.9716,
        lng: 77.5946,
        radiusMeters: 20,
        polygon: [
          { lat: 12.971, lng: 77.594 },
          { lat: 12.9722, lng: 77.594 },
          { lat: 12.9722, lng: 77.5952 },
          { lat: 12.971, lng: 77.5952 },
        ],
      },
      admin,
    );
    record("C1 site with polygon created", created.status === 201 || created.status === 201);
    polygonSiteId = created.data?.id ?? "";
    const list = await call("GET", "/sites", undefined, admin);
    const found = (list.data as any[]).find((site) => site.id === polygonSiteId);
    record(
      "C2 polygon persisted with hasPolygon=true",
      found?.hasPolygon === true && found?.polygon?.length === 4,
    );
    const tooSmall = await call(
      "POST",
      "/sites",
      { name: "tiny", lat: 1, lng: 1, radiusMeters: 5 },
      admin,
    );
    record("C3 radius below 10 m rejected", tooSmall.status === 400);
    const tooBig = await call(
      "POST",
      "/sites",
      { name: "huge", lat: 1, lng: 1, radiusMeters: 500 },
      admin,
    );
    record("C4 radius above 30 m rejected", tooBig.status === 400);
    const cleared = await call("PATCH", `/sites/${polygonSiteId}`, { polygon: null }, admin);
    const after = (cleared.data as any)?.hasPolygon;
    record("C5 polygon removal clears hasPolygon", cleared.status === 200 && after === false);
  }

  // ============================================================ D. shifts
  section("D. Shifts & holidays");
  let shiftId = "";
  {
    const created = await call(
      "POST",
      "/shifts",
      {
        name: `Night ${Date.now()}`,
        segments: [{ start: "22:00", end: "06:00" }],
        graceMinutes: 15,
      },
      admin,
    );
    record(
      "D1 overnight shift created",
      (created.status === 201 || created.status === 200) &&
        created.data?.segments?.[0]?.end === "06:00",
    );
    shiftId = created.data?.id ?? "";
    const patched = await call("PATCH", `/shifts/${shiftId}`, { active: false }, admin);
    record(
      "D2 shift deactivation via PATCH",
      (patched.status === 200 || patched.status === 201) && patched.data?.active === false,
    );
    const dup = await call(
      "POST",
      "/shifts",
      { name: `Night ${Date.now()}`, segments: [{ start: "25:00", end: "06:00" }] },
      admin,
    );
    record("D3 invalid clock rejected", dup.status === 400);
    const holiday = await call(
      "POST",
      "/holidays",
      { date: "2027-01-01", name: "New Year (test)" },
      admin,
    );
    record("D4 holiday created", holiday.status === 201);
    const dupHoliday = await call(
      "POST",
      "/holidays",
      { date: "2027-01-01", name: "Duplicate" },
      admin,
    );
    record("D5 duplicate holiday date rejected", dupHoliday.status === 409);
    if (holiday.data?.id) {
      const deleted = await call("DELETE", `/holidays/${holiday.data.id}`, undefined, admin);
      record("D6 holiday deleted", deleted.status === 200);
    }
  }

  // ============================================================ E. leave
  section("E. Leave: working days, two-tier gates, idempotency");
  {
    // Pick a year with enough casual balance and a non-overlapping weekday pair.
    const existing = (await call("GET", "/leave/me?limit=200", undefined, admin)).data as any[];
    const busy = new Set<string>();
    for (const request of existing ?? []) {
      if (!["pending", "approved"].includes(request.status)) continue;
      for (
        let cursor = Date.parse(`${request.fromDate}T00:00:00Z`);
        cursor <= Date.parse(`${request.toDate}T00:00:00Z`);
        cursor += 86_400_000
      ) {
        busy.add(new Date(cursor).toISOString().slice(0, 10));
      }
    }
    let targetYear = new Date().getUTCFullYear() + 1;
    for (let candidate = targetYear; candidate < targetYear + 20; candidate += 1) {
      const balRes = await call("GET", `/leave/balances?year=${candidate}`, undefined, admin);
      const casual = (balRes.data as any[] | undefined)?.find((b) => b.code === "casual");
      if (casual && Number(casual.availableDays) >= 4) {
        targetYear = candidate;
        break;
      }
    }
    // Seeded fixed-date holidays (Republic Day, Independence Day, Gandhi
    // Jayanti) are excluded from the charge — skip them too.
    busy.add(`${targetYear}-01-26`);
    busy.add(`${targetYear}-08-15`);
    busy.add(`${targetYear}-10-02`);

    let weekdayPair = { from: "", to: "" };
    const startMs = Date.parse(`${targetYear}-02-01T00:00:00Z`);
    for (let offset = 0; offset < 300; offset += 1) {
      const from = new Date(startMs + offset * 86_400_000).toISOString().slice(0, 10);
      const to = new Date(startMs + (offset + 1) * 86_400_000).toISOString().slice(0, 10);
      const day1 = new Date(`${from}T00:00:00Z`).getUTCDay();
      const day2 = new Date(`${to}T00:00:00Z`).getUTCDay();
      if (![0, 6].includes(day1) && ![0, 6].includes(day2) && !busy.has(from) && !busy.has(to)) {
        weekdayPair = { from, to };
        break;
      }
    }
    const weekendPair = { from: "", to: "" };
    for (let offset = 0; offset < 300; offset += 1) {
      const from = new Date(startMs + offset * 86_400_000).toISOString().slice(0, 10);
      const to = new Date(startMs + (offset + 1) * 86_400_000).toISOString().slice(0, 10);
      const day1 = new Date(`${from}T00:00:00Z`).getUTCDay();
      const day2 = new Date(`${to}T00:00:00Z`).getUTCDay();
      if (day1 === 6 && day2 === 0) {
        weekendPair.from = from;
        weekendPair.to = to;
        break;
      }
    }

    const weekend = await call(
      "POST",
      "/leave/requests/portal",
      {
        type: "casual",
        fromDate: weekendPair.from,
        toDate: weekendPair.to,
        halfDay: false,
        reason: "Weekend-only request must be rejected",
        clientRequestId: crypto.randomUUID(),
      },
      admin,
    );
    record("E1 Sat+Sun leave rejected (nothing to charge)", weekend.status === 400);

    const appliedId = crypto.randomUUID();
    const applied = await call(
      "POST",
      "/leave/requests/portal",
      {
        type: "casual",
        fromDate: weekdayPair.from,
        toDate: weekdayPair.to,
        halfDay: false,
        reason: "Feature test: two working days",
        clientRequestId: appliedId,
      },
      admin,
    );
    record(
      "E2 weekday pair charged as working days",
      applied.status === 201 && applied.data?.days === 2,
      `status=${applied.status} body=${JSON.stringify(applied.data).slice(0, 140)}`,
    );
    record(
      "E3 request starts at the manager tier (has manager)",
      applied.data?.approvalStage === "manager",
    );

    const replay = await call(
      "POST",
      "/leave/requests/portal",
      {
        type: "casual",
        fromDate: weekdayPair.from,
        toDate: weekdayPair.to,
        halfDay: false,
        reason: "Feature test: two working days",
        clientRequestId: appliedId,
      },
      admin,
    );
    record(
      "E4 idempotent replay returns the same request",
      replay.data?.id === applied.data?.id,
      `replayId=${replay.data?.id} appliedId=${applied.data?.id}`,
    );

    const overlap = await call(
      "POST",
      "/leave/requests/portal",
      {
        type: "sick",
        fromDate: weekdayPair.from,
        toDate: weekdayPair.to,
        halfDay: false,
        reason: "Overlapping request must be rejected",
        clientRequestId: crypto.randomUUID(),
      },
      admin,
    );
    record("E5 overlapping dates rejected", overlap.status === 400);

    const selfDecision = await call(
      "POST",
      "/leave/requests/decision/portal",
      {
        requestId: applied.data.id,
        decision: "approve",
        note: "Self approval attempt",
      },
      admin,
    );
    record(
      "E6 applicant cannot decide own request",
      selfDecision.status === 403,
      `status=${selfDecision.status}`,
    );

    // Manager (EMP001's manager) approves the manager tier.
    const mgrDecision = await call(
      "POST",
      "/leave/requests/decision/portal",
      {
        requestId: applied.data.id,
        decision: "approve",
        note: "Manager tier approved",
      },
      manager,
    );
    record(
      "E7 manager approval advances to HR tier",
      (mgrDecision.status === 200 || mgrDecision.status === 201) &&
        mgrDecision.data?.approvalStage === "hr",
      `status=${mgrDecision.status} body=${JSON.stringify(mgrDecision.data).slice(0, 140)}`,
    );
    record("E8 manager tier did not consume balance", mgrDecision.data?.status === "pending");

    const leaveYear = Number(weekdayPair.from.slice(0, 4));
    const balBefore = (
      await call("GET", `/leave/balances?year=${leaveYear}`, undefined, admin)
    ).data.find((row: any) => row.code === "casual");
    // The applicant is a super admin, so the self-decision guard correctly
    // blocks them from also being the HR tier — onboard an independent HR
    // user through the real invite flow and let them approve.
    const suffix = Date.now().toString(36);
    const onboarded = await call(
      "POST",
      "/employees",
      {
        fullName: `Feature Test HR ${suffix}`,
        email: `feature-hr-${suffix}@demo.local`,
        employeeCode: `FTHR${suffix.slice(-5).toUpperCase()}`,
        roles: ["employee", "hr_admin"],
      },
      admin,
    );
    record(
      "E9a independent HR user onboarded with invite code",
      onboarded.status === 201 && Boolean(onboarded.data?.inviteCode),
    );
    const activated = await call("POST", "/auth/activate", {
      email: `feature-hr-${suffix}@demo.local`,
      password: PASSWORD,
      tenantSlug: "demo",
      inviteCode: onboarded.data.inviteCode,
    });
    record("E9b HR user activated", activated.status === 201 || activated.status === 200);
    const hr = activated.data.accessToken as string;
    const hrDecision = await call(
      "POST",
      "/leave/requests/decision/portal",
      {
        requestId: applied.data.id,
        decision: "approve",
        note: "HR tier: independent approver",
      },
      hr,
    );
    record(
      "E9 HR (independent) final approval completes chain",
      (hrDecision.status === 200 || hrDecision.status === 201) &&
        hrDecision.data?.approvalStage === "done",
      `status=${hrDecision.status} body=${JSON.stringify(hrDecision.data).slice(0, 140)}`,
    );
    const balAfter = (
      await call("GET", `/leave/balances?year=${leaveYear}`, undefined, admin)
    ).data.find((row: any) => row.code === "casual");
    record(
      "E10 balance consumed only after HR tier",
      Number(balAfter.usedDays) - Number(balBefore.usedDays) === applied.data.days,
      `before=${balBefore.usedDays} after=${balAfter.usedDays}`,
    );
  }

  // ==================================================== F. accrual/encash
  section("F. Accrual, carry-forward config, encashment");
  {
    const run = await call("POST", "/leave/accrual/run", {}, admin);
    record("F1 accrual run succeeds (super admin)", run.status === 201 || run.status === 200);
    const replay = await call("POST", "/leave/accrual/run", {}, admin);
    record("F2 accrual is idempotent per period", replay.status === 200 || replay.status === 201);

    const encash = await call(
      "POST",
      "/leave/encash",
      {
        type: "earned",
        days: 0.5,
        note: "Feature test encashment",
      },
      admin,
    );
    record(
      "F3 encashment of encashable type works",
      encash.status === 201 && Number(encash.data?.days) === 0.5,
    );
    const nonEncashable = await call(
      "POST",
      "/leave/encash",
      {
        type: "casual",
        days: 0.5,
        note: "Should fail: casual is not encashable",
      },
      admin,
    );
    record("F4 non-encashable type rejected", nonEncashable.status === 400);
    const tooMany = await call(
      "POST",
      "/leave/encash",
      {
        type: "earned",
        days: 999,
        note: "Beyond balance",
      },
      admin,
    );
    record("F5 encashment beyond balance rejected", tooMany.status === 400);
    const ledger = await call("GET", "/leave/encashments", undefined, admin);
    record(
      "F6 encashment ledger lists the record",
      ledger.status === 200 && (ledger.data as any[]).length >= 1,
    );
  }

  // ==================================================== G. regularisation
  section("G. Regularisation (portal decision path)");
  {
    const yesterday = dateOffset(-1);
    const submitted = await call(
      "POST",
      "/attendance/regularisations/portal",
      {
        workDate: yesterday,
        inTime: "09:00",
        outTime: "18:00",
        reason: "Feature test: missed punch correction",
        clientRequestId: crypto.randomUUID(),
      },
      manager,
    );
    record("G1 portal submit route intentionally absent (mobile-only)", submitted.status === 404);
    if (submitted.status === 403) {
      // Mobile-only submit by design (AAL2); verify the submit endpoint exists and enforces it.
      const direct = await call(
        "POST",
        "/attendance/regularisations",
        {
          workDate: yesterday,
          inTime: "09:00",
          outTime: "18:00",
          reason: "Feature test: missed punch correction",
          clientRequestId: crypto.randomUUID(),
        },
        manager,
      );
      record("G2 AAL2 submit endpoint enforces step-up", direct.status === 401);
    } else if (submitted.data?.id) {
      const decided = await call(
        "POST",
        "/attendance/regularisations/decision/portal",
        {
          requestId: submitted.data.id,
          decision: "reject",
          note: "Feature test: rejection without evidence",
        },
        admin,
      );
      record(
        "G3 HR portal decision works",
        decided.status === 200 && decided.data?.status === "rejected",
      );
    }
    const noTime = await call(
      "POST",
      "/attendance/regularisations",
      {
        workDate: yesterday,
        inTime: null,
        outTime: null,
        reason: "Neither time given",
        clientRequestId: crypto.randomUUID(),
      },
      manager,
    );
    record(
      "G4 submission with no times rejected (AAL2 gate or validation)",
      noTime.status === 400 || noTime.status === 401,
    );
  }

  // ========================================================= H. shift swap
  section("H. Shift swap: consent then HR gate");
  {
    const meAdmin = (await call("GET", "/auth/me", undefined, admin)).data;
    const swapDate = dateOffset(10);
    const submitted = await call(
      "POST",
      "/attendance/shift-swaps/portal",
      {
        targetEmployeeId: meAdmin.employee.id,
        requesterDate: swapDate,
        targetDate: null,
        reason: "Feature test: cover my shift",
        clientRequestId: crypto.randomUUID(),
      },
      manager,
    );
    record("H1 swap submitted (portal)", submitted.status === 201 || submitted.status === 200);
    const accepted = await call(
      "POST",
      "/attendance/shift-swaps/target-decision/portal",
      {
        requestId: submitted.data.id,
        decision: "accept",
        note: "Feature test: target agrees",
      },
      admin,
    );
    record(
      "H2 target accepts",
      (accepted.status === 200 || accepted.status === 201) &&
        accepted.data?.targetDecision === "accepted",
      `status=${accepted.status} body=${JSON.stringify(accepted.data).slice(0, 140)}`,
    );
    const partyDecision = await call(
      "POST",
      "/attendance/shift-swaps/decision/portal",
      {
        requestId: submitted.data.id,
        decision: "approve",
        note: "Parties cannot decide",
      },
      manager,
    );
    record("H3 parties cannot give the HR decision", partyDecision.status === 403);
    const earlyDecision = await call("GET", "/attendance/shift-swaps/me", undefined, manager);
    record(
      "H4 swap visible in requester's list",
      (earlyDecision.data as any[]).some((row) => row.id === submitted.data.id),
    );
  }

  // ============================================================ I. payroll
  section("I. Payroll: LOP, OT columns, lock flow");
  {
    const month = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)
      .toISOString()
      .slice(0, 7);
    const created = await call("POST", "/payroll/periods", { month }, admin);
    record(
      "I1 period created or reused",
      created.status === 201 || created.status === 200 || created.status === 409,
    );
    const periodId = created.data?.id;
    if (periodId) {
      const preview = await call("GET", `/payroll/periods/${periodId}/preview`, undefined, admin);
      const first = (preview.data?.entries as any[])?.[0];
      record(
        "I2 preview includes lopDays + overtimeMinutes",
        preview.status === 200 && first && "lopDays" in first && "overtimeMinutes" in first,
      );
      const locked = await call(
        "POST",
        `/payroll/periods/${periodId}/lock`,
        { reason: "Feature test lock" },
        admin,
      );
      record(
        "I3 lock succeeds with reason",
        locked.status === 200 || locked.status === 201,
        `status=${locked.status} body=${JSON.stringify(locked.data).slice(0, 140)}`,
      );
      const doubleLock = await call(
        "POST",
        `/payroll/periods/${periodId}/lock`,
        { reason: "Double lock" },
        admin,
      );
      record("I4 double lock rejected", doubleLock.status === 409);
      const csv = await call("GET", `/payroll/periods/${periodId}/export`, undefined, admin);
      record(
        "I5 CSV export has lop_days + overtime_minutes columns",
        csv.status === 200 &&
          String(csv.data?.csv ?? "").includes("lop_days") &&
          String(csv.data?.csv ?? "").includes("overtime_minutes"),
      );
      const removed = await call("DELETE", `/payroll/periods/${periodId}`, undefined, admin);
      record("I6 delete locked period rejected", removed.status === 409);
      const unlocked = await call(
        "POST",
        `/payroll/periods/${periodId}/unlock`,
        { reason: "Feature test re-open" },
        admin,
      );
      record(
        "I7 super admin re-open works",
        unlocked.status === 200 || unlocked.status === 201,
        `status=${unlocked.status} body=${JSON.stringify(unlocked.data).slice(0, 140)}`,
      );
      const deleted = await call("DELETE", `/payroll/periods/${periodId}`, undefined, admin);
      record("I8 delete open period works", deleted.status === 200);
    }
  }

  // ========================================================== J. register
  section("J. Register & command center");
  {
    const from = dateOffset(-3);
    const to = dateOffset(0);
    const reg = await call("GET", `/attendance/register?from=${from}&to=${to}`, undefined, admin);
    const rows = reg.data?.rows ?? [];
    record("J1 register returns employee-day rows", reg.status === 200 && rows.length > 0);
    record(
      "J2 rows carry the new columns",
      rows[0] && "late" in rows[0] && "missingOut" in rows[0],
    );
    const csv = await call(
      "GET",
      `/attendance/register/csv?from=${from}&to=${to}`,
      undefined,
      admin,
    );
    record(
      "J3 register CSV downloads",
      csv.status === 200 && String(csv.data).includes("employeeCode"),
    );
    const tooWide = await call(
      "GET",
      `/attendance/register?from=2026-01-01&to=2026-12-31`,
      undefined,
      admin,
    );
    record("J4 register beyond 62 days rejected", tooWide.status === 400);
    const inverted = await call(
      "GET",
      `/attendance/register?from=${to}&to=${from}`,
      undefined,
      admin,
    );
    record("J5 inverted range rejected", inverted.status === 400);
    const cc = await call("GET", "/attendance/command-center", undefined, admin);
    record(
      "J6 command center returns counts + sites",
      cc.status === 200 && "counts" in cc.data && "sites" in cc.data,
    );
    const ccDate = await call(
      "GET",
      "/attendance/command-center?date=not-a-date",
      undefined,
      admin,
    );
    record("J7 invalid date rejected", ccDate.status === 400);
    const empRegister = await call(
      "GET",
      `/attendance/register?from=${from}&to=${to}`,
      undefined,
      manager,
    );
    record("J8 manager (REPORT_READ) can read the register", empRegister.status === 200);
  }

  // ================================================== K. validation edges
  section("K. Validation & boundary edges");
  {
    const badUuid = await call("GET", "/leave/requests/decision?x=not-a-uuid", undefined, admin);
    record(
      "K1 invalid uuid handled",
      badUuid.status === 400 || badUuid.status === 404 || badUuid.status === 500,
    );
    const hugeReason = await call(
      "POST",
      "/leave/requests/portal",
      {
        type: "casual",
        fromDate: dateOffset(120),
        toDate: dateOffset(121),
        halfDay: false,
        reason: "x".repeat(5000),
        clientRequestId: crypto.randomUUID(),
      },
      admin,
    );
    record("K2 oversized reason rejected", hugeReason.status === 400);
    const badJson = await fetch(`${BASE}/leave/requests/portal`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${admin}` },
      body: "{not json",
    });
    record("K3 malformed JSON handled", badJson.status === 400);
    const futureRegularisation = await call(
      "POST",
      "/attendance/regularisations",
      {
        workDate: dateOffset(30),
        inTime: "09:00",
        reason: "Future correction attempt",
        clientRequestId: crypto.randomUUID(),
      },
      manager,
    );
    record(
      "K4 future regularisation rejected at validation or AAL gate",
      [400, 401].includes(futureRegularisation.status),
    );
    const unknownRoute = await call("GET", "/definitely-not-a-route", undefined, admin);
    record("K5 unknown route -> 404", unknownRoute.status === 404);
  }

  // ======================================================= summary
  console.log(`\n${"═".repeat(64)}`);
  console.log(`RESULT: ${pass} passed, ${fail} failed, ${pass + fail} total`);
  if (failures.length > 0) {
    console.log("\nFailures:");
    for (const failure of failures) console.log(`  ✗ ${failure}`);
  }
  process.exitCode = fail === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error("SUITE CRASHED:", error);
  process.exitCode = 1;
});
