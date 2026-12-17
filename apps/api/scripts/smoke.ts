/**
 * End-to-end smoke test: AAL2 step-up, punch, and the leave lifecycle.
 *
 * Uses the device keypair written by `db:seed` to produce a real ECDSA P-256
 * signature, exactly as the Android client does.
 *
 * Run with the API up:  pnpm --filter @rfapp/api smoke
 */
import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildStepUpSignedPayload, payloadHashOf } from "@rfapp/crypto";

interface SeededDevice {
  tenantSlug: string;
  email: string;
  password: string;
  userId: string;
  employeeId: string | null;
  deviceId: string;
  privateKeyJwk: JsonWebKey;
  embedding: number[];
  site: { lat: number; lng: number; id: string | null };
}

interface SigningDevice {
  deviceId: string;
  privateKeyJwk: JsonWebKey;
  embedding: number[];
}

interface Location {
  lat: number;
  lng: number;
  accuracyMeters: number;
  bssid: null;
  beaconId: null;
  isMocked: boolean;
  capturedAt: string;
}

const BASE = process.env.API_URL ?? "http://localhost:4100/api";
const MANAGER_EMAIL = "manager@demo.local";
const MANAGER_PASSWORD = "ChangeMe123!";

function loadDevice(): SeededDevice {
  const path = resolve(process.cwd(), ".dev/device-key.json");
  return JSON.parse(readFileSync(path, "utf8")) as SeededDevice;
}

async function waitForApi(): Promise<Record<string, unknown>> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/health`);
      if (response.ok) return (await response.json()) as Record<string, unknown>;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`API at ${BASE} did not become ready`);
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  actionToken?: string,
): Promise<any> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (actionToken) headers["x-action-token"] = actionToken;

  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) {
    throw new Error(`${method} ${path} -> ${response.status}: ${text}`);
  }
  return data;
}

/** Run a challenge → sign → verify cycle and return the action token. */
async function mintActionToken(
  accessToken: string,
  device: SigningDevice,
  action: string,
  body: unknown,
  location: Location,
  livenessScore = 0.97,
): Promise<string> {
  const payloadHash = payloadHashOf(body);

  const challenge = await call(
    "POST",
    "/auth/step-up/challenge",
    { action, deviceId: device.deviceId, payloadHash },
    accessToken,
  );

  const signedAt = new Date().toISOString();
  const signedPayload = buildStepUpSignedPayload({
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    payloadHash,
    deviceId: device.deviceId,
    signedAt,
    location,
    livenessScore,
    faceEmbedding: device.embedding,
  });

  const privateKey = createPrivateKey({ key: device.privateKeyJwk, format: "jwk" });
  const signatureB64 = sign("sha256", Buffer.from(signedPayload, "utf8"), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  }).toString("base64");

  const verified = await call(
    "POST",
    "/auth/step-up/verify",
    {
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      assertion: {
        deviceId: device.deviceId,
        signatureB64,
        signatureFormat: "ieee-p1363",
        signedAt,
        livenessScore,
      },
      faceEmbedding: device.embedding,
      location,
    },
    accessToken,
  );

  return verified.actionToken;
}

function locationAt(lat: number, lng: number): Location {
  return {
    lat,
    lng,
    accuracyMeters: 8,
    bssid: null,
    beaconId: null,
    isMocked: false,
    capturedAt: new Date().toISOString(),
  };
}

/** A date far in the future, unique per run, so repeat runs never overlap. */
function futureLeaveDates(year: number): { fromDate: string; toDate: string } {
  // Leave is charged in working days, so the pair must be two consecutive
  // weekdays — a Sat+Sun pair would be rejected as "nothing to charge".
  const startDay = 1 + Math.floor(Math.random() * 300);
  for (let day = startDay; day < 355; day += 1) {
    const from = new Date(Date.UTC(year, 0, day));
    const to = new Date(Date.UTC(year, 0, day + 1));
    const fromOk = from.getUTCDay() !== 0 && from.getUTCDay() !== 6;
    const toOk = to.getUTCDay() !== 0 && to.getUTCDay() !== 6;
    if (fromOk && toOk) {
      return { fromDate: from.toISOString().slice(0, 10), toDate: to.toISOString().slice(0, 10) };
    }
  }
  throw new Error("no weekday pair found");
}

async function expectFailure(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
    console.log(label, "UNEXPECTED SUCCESS");
    process.exitCode = 1;
  } catch {
    console.log(label, "rejected (expected)");
  }
}

async function main(): Promise<void> {
  const seeded = loadDevice();
  const adminDevice: SigningDevice = {
    deviceId: seeded.deviceId,
    privateKeyJwk: seeded.privateKeyJwk,
    embedding: seeded.embedding,
  };
  const atOffice = locationAt(seeded.site.lat, seeded.site.lng);
  // Leave is `record_only`: applying from far outside the geofence must work.
  const atHome = locationAt(0, 0);

  const health = await waitForApi();
  console.log("1. health          ", health.status, "db=", health.db, "redis=", health.redis);

  const session = await call("POST", "/auth/login", {
    email: seeded.email,
    password: seeded.password,
    tenantSlug: seeded.tenantSlug,
  });
  console.log("2. login            aal=", session.aal);

  const me = await call("GET", "/auth/me", undefined, session.accessToken);
  console.log("3. me               ", me.employee?.employeeCode, me.roles.join(","));

  // ------------------------------------------------------------------ punch

  const punchBody = {
    type: "IN",
    clientEventId: randomUUID(),
    occurredAt: new Date().toISOString(),
  };
  const punchToken = await mintActionToken(
    session.accessToken,
    adminDevice,
    "attendance.punch",
    punchBody,
    atOffice,
  );

  const punch = await call("POST", "/attendance/punch", punchBody, session.accessToken, punchToken);
  console.log("4. punch            hash=", String(punch.hash).slice(0, 16));

  const history = await call("GET", "/attendance/me?limit=5", undefined, session.accessToken);
  console.log("5. history          events=", history.length, "latest=", history[0]?.eventType);

  await expectFailure("6. punch tamper    ", () =>
    call(
      "POST",
      "/attendance/punch",
      { ...punchBody, type: "OUT" },
      session.accessToken,
      punchToken,
    ),
  );
  await expectFailure("7. punch replay    ", () =>
    call("POST", "/attendance/punch", punchBody, session.accessToken, punchToken),
  );

  // ------------------------------------------------------------------ leave

  // Repeated runs can land on a date an earlier run already used. Retry with
  // fresh dates when the server reports an overlap instead of failing the gate.
  //
  // Each run permanently spends casual/sick days in the year it books (the
  // approved request is never cancelled). Advance to a year no earlier run has
  // touched so the smoke gate always starts with a full balance.
  const priorRequests = await call("GET", "/leave/me?limit=200", undefined, session.accessToken);
  const priorYears = (priorRequests as any[])
    .map((row) => Number.parseInt(String(row.fromDate ?? "").slice(0, 4), 10))
    .filter((year) => Number.isInteger(year) && year >= 2000);
  const leaveYear = Math.max(2030, ...priorYears.map((year) => year + 1));
  const buildApplyBody = (dates: { fromDate: string; toDate: string }) => ({
    type: "casual",
    fromDate: dates.fromDate,
    toDate: dates.toDate,
    halfDay: false,
    reason: "Smoke test: family event",
    clientRequestId: randomUUID(),
  });

  const types = await call("GET", "/leave/types", undefined, session.accessToken);
  const balances = await call(
    "GET",
    `/leave/balances?year=${leaveYear}`,
    undefined,
    session.accessToken,
  );
  const casual = balances.find((row: any) => row.code === "casual");
  const casualUsedBefore = Number(casual?.usedDays ?? 0);
  console.log(
    "8. leave catalogue  ",
    types.length,
    "types, casual available=",
    casual?.availableDays,
  );

  let applyBody = buildApplyBody(futureLeaveDates(leaveYear));

  await expectFailure("9. leave no token  ", () =>
    call("POST", "/leave/requests", applyBody, session.accessToken),
  );

  let applied: any;
  let applyToken = "";
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    applyToken = await mintActionToken(
      session.accessToken,
      adminDevice,
      "leave.apply",
      applyBody,
      atHome,
    );
    try {
      applied = await call("POST", "/leave/requests", applyBody, session.accessToken, applyToken);
      break;
    } catch (error) {
      if (!String(error).includes("overlap") || attempt === 5) throw error;
      applyBody = buildApplyBody(futureLeaveDates(leaveYear));
    }
  }
  if (!applied) throw new Error("could not apply for leave after 5 attempts");
  console.log(
    "10. leave applied   ",
    applied.status,
    `${applied.fromDate}..${applied.toDate}`,
    `${applied.days}d`,
  );

  // A retry with the same idempotency key returns the original request.
  const replayedApply = await call(
    "POST",
    "/leave/requests",
    applyBody,
    session.accessToken,
    applyToken,
  );
  console.log(
    "11. idempotent retry",
    replayedApply.id === applied.id ? "same request (expected)" : "DUPLICATE CREATED",
  );
  if (replayedApply.id !== applied.id) process.exitCode = 1;

  // Self-approval must be refused even for a super admin.
  const selfDecisionBody = {
    requestId: applied.id,
    decision: "approve",
    note: "self",
  };
  const selfToken = await mintActionToken(
    session.accessToken,
    adminDevice,
    "leave.approve",
    selfDecisionBody,
    atHome,
  );
  await expectFailure("12. self-approval  ", () =>
    call("POST", "/leave/requests/decision", selfDecisionBody, session.accessToken, selfToken),
  );

  // -------------------------------------------------------- manager approval

  const managerSession = await call("POST", "/auth/login", {
    email: MANAGER_EMAIL,
    password: MANAGER_PASSWORD,
    tenantSlug: seeded.tenantSlug,
  });

  const managerMe = await call("GET", "/auth/me", undefined, managerSession.accessToken);
  if (managerMe.faceEnrolled) {
    await expectFailure("12b. face overwrite", () =>
      call(
        "POST",
        "/enrollment/face",
        { embedding: seeded.embedding, modelVersion: "smoke-v1", quality: 0.99 },
        managerSession.accessToken,
      ),
    );
    await call(
      "POST",
      `/employees/${managerMe.employee.id}/reset-face`,
      undefined,
      session.accessToken,
    );
  }

  await call(
    "POST",
    "/enrollment/face",
    { embedding: seeded.embedding, modelVersion: "smoke-v1", quality: 0.99 },
    managerSession.accessToken,
  );

  const managerKeys = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const managerJwk = managerKeys.publicKey.export({ format: "jwk" });
  const managerDevice = await call(
    "POST",
    "/devices/register",
    { publicKeyJwk: managerJwk, hardwareBacked: false, keyAttestationChain: null },
    managerSession.accessToken,
  );
  const managerSigner: SigningDevice = {
    deviceId: managerDevice.deviceId,
    privateKeyJwk: managerKeys.privateKey.export({ format: "jwk" }),
    embedding: seeded.embedding,
  };

  const pendingBefore = await call("GET", "/leave/pending", undefined, managerSession.accessToken);
  const pendingIds = pendingBefore.map((row: any) => row.id);
  console.log("13. pending list    ", pendingBefore.length, "awaiting decision");
  if (!pendingIds.includes(applied.id)) {
    console.log("    manager does not see the new request");
    process.exitCode = 1;
  }

  const decisionBody = { requestId: applied.id, decision: "approve", note: "Enjoy" };
  const decisionToken = await mintActionToken(
    managerSession.accessToken,
    managerSigner,
    "leave.approve",
    decisionBody,
    atHome,
  );
  const decided = await call(
    "POST",
    "/leave/requests/decision",
    decisionBody,
    managerSession.accessToken,
    decisionToken,
  );
  console.log("14. manager approve ", decided.status, "stage=", decided.approvalStage);
  if (decided.status !== "pending" || decided.approvalStage !== "hr") {
    console.log("    expected the request to advance to the HR tier");
    process.exitCode = 1;
  }

  await expectFailure("15. approve replay ", () =>
    call(
      "POST",
      "/leave/requests/decision",
      decisionBody,
      managerSession.accessToken,
      decisionToken,
    ),
  );

  // The manager tier must not touch the balance: days stay pending until HR
  // gives the final approval.
  const balancesAfter = await call(
    "GET",
    `/leave/balances?year=${leaveYear}`,
    undefined,
    session.accessToken,
  );
  const casualAfter = balancesAfter.find((row: any) => row.code === "casual");
  console.log(
    "16. balance held    ",
    `used=${casualAfter?.usedDays}`,
    `pending=${casualAfter?.pendingDays}`,
  );
  if (Number(casualAfter?.usedDays) !== casualUsedBefore) {
    console.log("    manager approval must not consume days yet");
    process.exitCode = 1;
  }
  if (Number(casualAfter?.pendingDays) < applied.days) {
    console.log("    expected the days to stay pending for the HR tier");
    process.exitCode = 1;
  }

  // ------------------------------------------------------------- cancellation

  let cancelApplyBody = {
    type: "sick",
    ...futureLeaveDates(leaveYear),
    halfDay: false,
    reason: "Smoke test: to be cancelled",
    clientRequestId: randomUUID(),
  };
  let toCancel: any;
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const cancelApplyToken = await mintActionToken(
      session.accessToken,
      adminDevice,
      "leave.apply",
      cancelApplyBody,
      atHome,
    );
    try {
      toCancel = await call(
        "POST",
        "/leave/requests",
        cancelApplyBody,
        session.accessToken,
        cancelApplyToken,
      );
      break;
    } catch (error) {
      if (!String(error).includes("overlap") || attempt === 5) throw error;
      cancelApplyBody = {
        type: "sick",
        ...futureLeaveDates(leaveYear),
        halfDay: false,
        reason: "Smoke test: to be cancelled",
        clientRequestId: randomUUID(),
      };
    }
  }
  if (!toCancel) throw new Error("could not create the cancellation fixture after 5 attempts");

  const cancelBody = { requestId: toCancel.id, reason: "Changed plans" };
  const cancelToken = await mintActionToken(
    session.accessToken,
    adminDevice,
    "leave.cancel",
    cancelBody,
    atHome,
  );

  // The target id is inside the signed body, so swapping it must fail.
  await expectFailure("17. cancel tamper   ", () =>
    call(
      "POST",
      "/leave/requests/cancel",
      { ...cancelBody, requestId: applied.id },
      session.accessToken,
      cancelToken,
    ),
  );

  const cancelled = await call(
    "POST",
    "/leave/requests/cancel",
    cancelBody,
    session.accessToken,
    cancelToken,
  );
  console.log("18. cancelled       ", cancelled.status);

  await expectFailure("19. cancel replay   ", () =>
    call("POST", "/leave/requests/cancel", cancelBody, session.accessToken, cancelToken),
  );

  const mine = await call("GET", "/leave/me?limit=10", undefined, session.accessToken);
  console.log("20. my requests     ", mine.length, "latest=", mine[0]?.status);

  // ------------------------------------------------------- team attendance

  const today = new Date().toISOString().slice(0, 10);
  const team = await call(
    "GET",
    `/attendance/team?from=${today}&to=${today}&limit=100`,
    undefined,
    managerSession.accessToken,
  );
  const seesEmployee = team.some((row: any) => row.employeeCode === "EMP001");
  console.log("21. team attendance ", team.length, "events, EMP001 visible =", seesEmployee);
  if (!seesEmployee) process.exitCode = 1;

  const orgView = await call(
    "GET",
    `/attendance/team?from=${today}&to=${today}&limit=100`,
    undefined,
    session.accessToken,
  );
  console.log("22. org attendance  ", orgView.length, "events (super admin)");

  await expectFailure("23. bad date range  ", () =>
    call(
      "GET",
      "/attendance/team?from=2026-13-01&to=2026-12-01",
      undefined,
      managerSession.accessToken,
    ),
  );

  // ------------------------------------------------------------- onboarding

  const suffix = randomUUID().slice(0, 8);
  const newEmail = `onboard.${suffix}@demo.local`;
  const newPassword = "SelfChosen123!";
  const created = await call(
    "POST",
    "/employees",
    {
      fullName: `Onboard Test ${suffix}`,
      email: newEmail,
      employeeCode: `ONB${suffix.toUpperCase()}`,
      siteId: seeded.site.id,
      roles: ["employee"],
    },
    session.accessToken,
  );
  console.log(
    "24. employee created",
    created.employee.status,
    "code=",
    created.inviteCode.length,
    "chars",
  );
  if (created.employee.status !== "invited") process.exitCode = 1;

  // An invited account must not be able to sign in before activation.
  await expectFailure("25. pre-activation ", () =>
    call("POST", "/auth/login", { email: newEmail, password: newPassword, tenantSlug: "demo" }),
  );

  const activated = await call("POST", "/auth/activate", {
    email: newEmail,
    inviteCode: created.inviteCode,
    password: newPassword,
    tenantSlug: "demo",
  });
  const newMe = await call("GET", "/auth/me", undefined, activated.accessToken);
  console.log("26. activated       ", newMe.employee?.employeeCode, "face=", newMe.faceEnrolled);
  if (newMe.faceEnrolled) process.exitCode = 1;

  // Reusing the same invite code must fail: it is single-use.
  await expectFailure("27. invite replay   ", () =>
    call("POST", "/auth/activate", {
      email: newEmail,
      inviteCode: created.inviteCode,
      password: newPassword,
      tenantSlug: "demo",
    }),
  );

  // A punch without a face template must fail closed, even with a valid device.
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const newPrivateJwk = privateKey.export({ format: "jwk" }) as JsonWebKey;
  const newPublicJwk = publicKey.export({ format: "jwk" });
  const newDevice = await call(
    "POST",
    "/devices/register",
    {
      publicKeyJwk: { ...newPublicJwk, ext: true, key_ops: ["verify"] },
      keyAttestationChain: null,
      hardwareBacked: false,
    },
    activated.accessToken,
  );
  const newSigner: SigningDevice = {
    deviceId: newDevice.deviceId,
    privateKeyJwk: newPrivateJwk,
    embedding: seeded.embedding,
  };

  const firstPunchBody = {
    type: "IN",
    clientEventId: randomUUID(),
    occurredAt: new Date().toISOString(),
  };
  await expectFailure("28. punch no face   ", () =>
    mintActionToken(activated.accessToken, newSigner, "attendance.punch", firstPunchBody, atOffice),
  );

  await call(
    "POST",
    "/enrollment/face",
    { embedding: seeded.embedding, modelVersion: "smoke-v1", quality: 0.99 },
    activated.accessToken,
  );
  const newPunchToken = await mintActionToken(
    activated.accessToken,
    newSigner,
    "attendance.punch",
    firstPunchBody,
    atOffice,
  );
  const newPunch = await call(
    "POST",
    "/attendance/punch",
    firstPunchBody,
    activated.accessToken,
    newPunchToken,
  );
  console.log(
    "29. onboard punch   ",
    firstPunchBody.type,
    "hash=",
    String(newPunch.hash).slice(0, 16),
  );

  const roster = await call("GET", "/employees", undefined, session.accessToken);
  const onboarded = roster.find((row: any) => row.email === newEmail);
  console.log(
    "30. roster          ",
    onboarded?.status,
    "face=",
    onboarded?.faceEnrolled,
    "devices=",
    onboarded?.deviceCount,
  );
  if (onboarded?.status !== "active" || !onboarded.faceEnrolled) {
    process.exitCode = 1;
  }

  // --------------------------------------------------- role-based access: self

  const plainEmployeeId = newMe.employee.id;
  const adminEmployeeId = me.employee.id;

  // A plain employee must be fenced to their own data, even at full strength.
  await expectFailure("31. emp team read  ", () =>
    call("GET", "/attendance/team", undefined, activated.accessToken),
  );
  await expectFailure("32. emp pending    ", () =>
    call("GET", "/leave/pending", undefined, activated.accessToken),
  );
  await expectFailure("33. emp roster     ", () =>
    call("GET", "/employees", undefined, activated.accessToken),
  );
  await expectFailure("34. emp manual     ", () =>
    call(
      "POST",
      "/attendance/manual",
      {
        employeeId: adminEmployeeId,
        type: "IN",
        occurredAt: new Date().toISOString(),
        reason: "should be refused for a plain employee",
      },
      activated.accessToken,
    ),
  );
  await expectFailure("35. emp remove     ", () =>
    call("DELETE", `/employees/${adminEmployeeId}`, undefined, activated.accessToken),
  );

  const empHistory = await call("GET", "/attendance/me", undefined, activated.accessToken);
  const empBalances = await call("GET", "/leave/balances", undefined, activated.accessToken);
  console.log(
    "36. emp self-scope  ",
    `history=${empHistory.length}`,
    `balances=${empBalances.length}`,
  );
  if (empHistory.length < 1 || empBalances.length < 1) process.exitCode = 1;

  // --------------------------------------------- role-based access: HR admin

  const hrEmail = `onboard.hr.${suffix}@demo.local`;
  const hrCreated = await call(
    "POST",
    "/employees",
    {
      fullName: `Onboard HR ${suffix}`,
      email: hrEmail,
      employeeCode: `ONBH${suffix.toUpperCase()}`,
      siteId: seeded.site.id,
      roles: ["employee", "hr_admin"],
    },
    session.accessToken,
  );
  const hrActivated = await call("POST", "/auth/activate", {
    email: hrEmail,
    inviteCode: hrCreated.inviteCode,
    password: newPassword,
    tenantSlug: "demo",
  });
  console.log("37. hr admin created", hrCreated.employee.status, "roles=employee,hr_admin");

  const hrRoster = await call("GET", "/employees", undefined, hrActivated.accessToken);
  console.log("38. hr roster       ", hrRoster.length, "employees visible");

  // Portal correction with a mandatory reason; lands in the hash chain.
  const manualOk = await call(
    "POST",
    "/attendance/manual",
    {
      employeeId: plainEmployeeId,
      type: "IN",
      occurredAt: new Date(Date.now() - 60_000).toISOString(),
      reason: "Gate CCTV confirms 09:02 entry; forgot to punch",
    },
    hrActivated.accessToken,
  );
  console.log("39. manual mark     ", manualOk.source, "hash=", String(manualOk.hash).slice(0, 16));
  if (manualOk.source !== "hr_manual" || !manualOk.manualReason) process.exitCode = 1;

  await expectFailure("40. manual no why  ", () =>
    call(
      "POST",
      "/attendance/manual",
      {
        employeeId: plainEmployeeId,
        type: "IN",
        occurredAt: new Date().toISOString(),
        reason: "no",
      },
      hrActivated.accessToken,
    ),
  );
  await expectFailure("41. manual unknown ", () =>
    call(
      "POST",
      "/attendance/manual",
      {
        employeeId: randomUUID(),
        type: "IN",
        occurredAt: new Date().toISOString(),
        reason: "employee does not exist in this tenant",
      },
      hrActivated.accessToken,
    ),
  );

  // The employee sees the correction with who made it and why.
  const correctedHistory = await call("GET", "/attendance/me", undefined, activated.accessToken);
  const corrected = correctedHistory.find(
    (row: any) => row.source === "hr_manual" && row.id === manualOk.eventId,
  );
  console.log(
    "42. employee sees   ",
    corrected ? `${corrected.eventType} by ${corrected.recordedByName}` : "MISSING",
  );
  if (corrected?.manualReason == null) process.exitCode = 1;

  // Leave: the employee applies (AAL2), HR decides from the portal (AAL1+note).
  const empLeaveBody = {
    type: "casual",
    ...futureLeaveDates(leaveYear + 1),
    halfDay: false,
    reason: "Smoke test: portal approval",
    clientRequestId: randomUUID(),
  };
  const empLeaveToken = await mintActionToken(
    activated.accessToken,
    newSigner,
    "leave.apply",
    empLeaveBody,
    atHome,
  );
  const empLeave = await call(
    "POST",
    "/leave/requests",
    empLeaveBody,
    activated.accessToken,
    empLeaveToken,
  );
  console.log("43. emp leave       ", empLeave.status, `${empLeave.fromDate}..${empLeave.toDate}`);

  await expectFailure("44. decide no note ", () =>
    call(
      "POST",
      "/leave/requests/decision/portal",
      { requestId: empLeave.id, decision: "approve" },
      hrActivated.accessToken,
    ),
  );

  const portalDecision = await call(
    "POST",
    "/leave/requests/decision/portal",
    { requestId: empLeave.id, decision: "approve", note: "Documents verified by HR" },
    hrActivated.accessToken,
  );
  console.log("45. portal decision ", portalDecision.status, "channel=portal");
  if (portalDecision.status !== "approved") process.exitCode = 1;

  // Final approval of the staged request from step 14: the HR tier consumes
  // the pending days only now.
  const hrFinal = await call(
    "POST",
    "/leave/requests/decision/portal",
    { requestId: applied.id, decision: "approve", note: "HR tier: chain complete" },
    hrActivated.accessToken,
  );
  console.log("45b. hr tier final  ", hrFinal.status, "stage=", hrFinal.approvalStage);
  if (hrFinal.status !== "approved" || hrFinal.approvalStage !== "done") {
    console.log("    expected HR approval to complete the chain");
    process.exitCode = 1;
  }
  const balancesFinal = await call(
    "GET",
    `/leave/balances?year=${leaveYear}`,
    undefined,
    session.accessToken,
  );
  const casualFinal = balancesFinal.find((row: any) => row.code === "casual");
  if (Number(casualFinal?.usedDays) - casualUsedBefore !== applied.days) {
    console.log("    expected used days to increase by", applied.days, "after HR approval");
    process.exitCode = 1;
  }

  // ------------------------------------------------ employee edit + audit log

  const renamed = await call(
    "PATCH",
    `/employees/${plainEmployeeId}`,
    { fullName: `Renamed ${suffix}`, siteId: seeded.site.id },
    hrActivated.accessToken,
  );
  console.log("46. hr edit employee", renamed.fullName, "site=", renamed.siteName);
  if (renamed.fullName !== `Renamed ${suffix}`) process.exitCode = 1;

  await expectFailure("47. hr self roles   ", () =>
    call(
      "PATCH",
      `/employees/${hrCreated.employee.id}`,
      { roles: ["employee"] },
      hrActivated.accessToken,
    ),
  );

  await expectFailure("48. emp audit read  ", () =>
    call("GET", "/audit", undefined, activated.accessToken),
  );
  await expectFailure("49. hr audit read   ", () =>
    call("GET", "/audit", undefined, hrActivated.accessToken),
  );

  const auditEntries = await call("GET", "/audit?limit=200", undefined, session.accessToken);
  const editEntry = auditEntries.find((row: any) => row.action === "employee.update");
  console.log(
    "50. audit read      ",
    `${auditEntries.length} entries, employee.update by ${editEntry?.actorName ?? "MISSING"}`,
  );
  if (editEntry?.actorName == null) process.exitCode = 1;

  // -------------------------------------------------------------- payroll

  const payrollMonth = new Date().toISOString().slice(0, 7);

  await expectFailure("51. emp payroll    ", () =>
    call("GET", "/payroll/periods", undefined, activated.accessToken),
  );
  await expectFailure("52. hr payroll     ", () =>
    call("GET", "/payroll/periods", undefined, hrActivated.accessToken),
  );

  // Stay repeatable: a failed run may have left this month behind. Re-open a
  // locked leftover first, then delete it.
  const existingPeriod = (
    await call("GET", "/payroll/periods", undefined, session.accessToken)
  ).find((row: any) => row.month === payrollMonth);
  if (existingPeriod) {
    if (existingPeriod.status === "locked") {
      await call(
        "POST",
        `/payroll/periods/${existingPeriod.id}/unlock`,
        { reason: "smoke cleanup: re-open the leftover month" },
        session.accessToken,
      );
    }
    await call("DELETE", `/payroll/periods/${existingPeriod.id}`, undefined, session.accessToken);
  }

  const payrollPeriod = await call(
    "POST",
    "/payroll/periods",
    { month: payrollMonth },
    session.accessToken,
  );
  console.log("53. period opened  ", payrollPeriod.month, payrollPeriod.status);
  if (payrollPeriod.status !== "open") process.exitCode = 1;

  await expectFailure("54. duplicate month", () =>
    call("POST", "/payroll/periods", { month: payrollMonth }, session.accessToken),
  );

  const livePreview = await call(
    "GET",
    `/payroll/periods/${payrollPeriod.id}/preview`,
    undefined,
    session.accessToken,
  );
  const liveEntry = livePreview.entries.find((row: any) => row.employeeId === plainEmployeeId);
  console.log(
    "55. live preview   ",
    `${livePreview.entries.length} employees, present=${liveEntry?.daysPresent}`,
    `manual=${liveEntry?.manualCorrections}`,
  );
  if (!liveEntry || liveEntry.daysPresent < 1 || liveEntry.manualCorrections < 1) {
    process.exitCode = 1;
  }

  await expectFailure("56. lock no reason ", () =>
    call(
      "POST",
      `/payroll/periods/${payrollPeriod.id}/lock`,
      { reason: "no" },
      session.accessToken,
    ),
  );
  await expectFailure("57. hr lock denied ", () =>
    call(
      "POST",
      `/payroll/periods/${payrollPeriod.id}/lock`,
      { reason: "HR admin must not lock payroll" },
      hrActivated.accessToken,
    ),
  );

  const lockedPeriod = await call(
    "POST",
    `/payroll/periods/${payrollPeriod.id}/lock`,
    { reason: "Smoke test: close the current month" },
    session.accessToken,
  );
  const lockedEntry = lockedPeriod.entries.find((row: any) => row.employeeId === plainEmployeeId);
  console.log(
    "58. period locked  ",
    lockedPeriod.period.status,
    `snapshot=${lockedPeriod.entries.length}`,
  );
  if (!lockedPeriod.locked || lockedPeriod.period.status !== "locked" || !lockedEntry) {
    process.exitCode = 1;
  }

  // A later attendance correction must not rewrite the locked snapshot.
  const manualAfterLock = await call(
    "POST",
    "/attendance/manual",
    {
      employeeId: plainEmployeeId,
      type: "IN",
      occurredAt: new Date(Date.now() - 120_000).toISOString(),
      reason: "Smoke test: correction after the month was locked",
    },
    hrActivated.accessToken,
  );
  const lockedAgain = await call(
    "GET",
    `/payroll/periods/${payrollPeriod.id}/preview`,
    undefined,
    session.accessToken,
  );
  const lockedEntryAgain = lockedAgain.entries.find(
    (row: any) => row.employeeId === plainEmployeeId,
  );
  console.log(
    "59. lock is stable ",
    lockedAgain.locked,
    `manual=${lockedEntryAgain?.manualCorrections}`,
  );
  if (
    !lockedAgain.locked ||
    lockedEntryAgain?.manualCorrections !== lockedEntry?.manualCorrections ||
    manualAfterLock.source !== "hr_manual"
  ) {
    process.exitCode = 1;
  }

  const exportedCsv = await call(
    "GET",
    `/payroll/periods/${payrollPeriod.id}/export`,
    undefined,
    session.accessToken,
  );
  const csvHasRow = exportedCsv.csv.includes(onboarded.employeeCode);
  const csvHasHeader = exportedCsv.csv.startsWith("employee_code,");
  console.log(
    "60. csv export     ",
    exportedCsv.filename,
    csvHasRow ? "row present" : "ROW MISSING",
  );
  if (!csvHasRow || !csvHasHeader) process.exitCode = 1;

  await expectFailure("61. emp export     ", () =>
    call("GET", `/payroll/periods/${payrollPeriod.id}/export`, undefined, activated.accessToken),
  );
  await expectFailure("62. hr export      ", () =>
    call("GET", `/payroll/periods/${payrollPeriod.id}/export`, undefined, hrActivated.accessToken),
  );
  await expectFailure("63. delete locked  ", () =>
    call("DELETE", `/payroll/periods/${payrollPeriod.id}`, undefined, session.accessToken),
  );
  await expectFailure("64. hr unlock      ", () =>
    call(
      "POST",
      `/payroll/periods/${payrollPeriod.id}/unlock`,
      { reason: "HR admin must not re-open payroll" },
      hrActivated.accessToken,
    ),
  );

  const unlockedPeriod = await call(
    "POST",
    `/payroll/periods/${payrollPeriod.id}/unlock`,
    { reason: "Smoke test: re-open to verify the live figures" },
    session.accessToken,
  );
  const unlockedEntry = unlockedPeriod.entries.find(
    (row: any) => row.employeeId === plainEmployeeId,
  );
  console.log(
    "65. period re-opened",
    unlockedPeriod.period.status,
    `manual=${unlockedEntry?.manualCorrections}`,
  );
  if (
    unlockedPeriod.locked ||
    unlockedPeriod.period.status !== "open" ||
    (unlockedEntry?.manualCorrections ?? 0) <= (lockedEntry?.manualCorrections ?? 0)
  ) {
    process.exitCode = 1;
  }

  const deletedPeriod = await call(
    "DELETE",
    `/payroll/periods/${payrollPeriod.id}`,
    undefined,
    session.accessToken,
  );
  console.log("66. period deleted ", deletedPeriod.deleted);
  if (!deletedPeriod.deleted) process.exitCode = 1;

  // ------------------------------------------- office geofence + auto out

  // The radius is hard-bounded at 10–20 m; 9 m is rejected by the contract.
  await expectFailure("67. radius too small", () =>
    call("PATCH", `/sites/${seeded.site.id}`, { radiusMeters: 9 }, session.accessToken),
  );

  // Move the office ~33 m north, then try to punch at the old coordinates.
  const movedLat = Number((seeded.site.lat + 0.0003).toFixed(6));
  await call(
    "PATCH",
    `/sites/${seeded.site.id}`,
    { lat: movedLat, lng: seeded.site.lng, radiusMeters: 15 },
    session.accessToken,
  );
  const stalePunchBody = {
    type: "OUT",
    clientEventId: randomUUID(),
    occurredAt: new Date().toISOString(),
  };
  await expectFailure("68. moved office    ", () =>
    mintActionToken(session.accessToken, adminDevice, "attendance.punch", stalePunchBody, atOffice),
  );
  await call(
    "PATCH",
    `/sites/${seeded.site.id}`,
    { lat: seeded.site.lat, lng: seeded.site.lng, radiusMeters: 15 },
    session.accessToken,
  );
  console.log("69. office restored ", seeded.site.lat, seeded.site.lng);

  // Only HR may configure automation; a plain employee is refused.
  await expectFailure("70. emp settings    ", () =>
    call("GET", "/attendance/settings", undefined, activated.accessToken),
  );
  await expectFailure("71. emp auto run    ", () =>
    call("POST", "/attendance/auto-punch-out/run", undefined, activated.accessToken),
  );

  // An unknown IANA zone is refused rather than silently stored.
  await expectFailure("72. bad time zone   ", () =>
    call(
      "PUT",
      "/attendance/settings",
      { enabled: true, time: "18:30", timeZone: "Mars/Olympus_Mons" },
      session.accessToken,
    ),
  );

  // Enable auto punch-out for the current UTC minute so the job is due now.
  const clock = new Date();
  const nowClock = `${String(clock.getUTCHours()).padStart(2, "0")}:${String(
    clock.getUTCMinutes(),
  ).padStart(2, "0")}`;
  const settings = await call(
    "PUT",
    "/attendance/settings",
    { enabled: true, time: nowClock, timeZone: "UTC" },
    session.accessToken,
  );
  console.log("73. automation on   ", settings.enabled, settings.time, settings.timeZone);
  if (!settings.enabled || settings.time !== nowClock) process.exitCode = 1;

  const autoRun = await call(
    "POST",
    "/attendance/auto-punch-out/run",
    undefined,
    session.accessToken,
  );
  console.log("74. auto punch-out  ", `${autoRun.employees} session(s), ${autoRun.days} day(s)`);
  if (autoRun.employees < 1) process.exitCode = 1;

  // The same local day is idempotent: a second run appends nothing.
  const autoReplay = await call(
    "POST",
    "/attendance/auto-punch-out/run",
    undefined,
    session.accessToken,
  );
  console.log("75. auto replay     ", `${autoReplay.employees} new session(s)`);
  if (autoReplay.employees !== 0) process.exitCode = 1;

  // The auto OUT is visible on the chain with its own source.
  const autoHistory = await call("GET", "/attendance/me", undefined, session.accessToken);
  const autoEvent = autoHistory.find((row: any) => row.source === "auto_punch_out");
  console.log(
    "76. auto event seen ",
    autoEvent ? `${autoEvent.eventType} hash=${String(autoEvent.hash).slice(0, 12)}` : "MISSING",
  );
  if (!autoEvent) process.exitCode = 1;

  // Disable it again so the demo tenant is left as it was.
  const disabled = await call(
    "PUT",
    "/attendance/settings",
    { enabled: false, time: nowClock, timeZone: "UTC" },
    session.accessToken,
  );
  console.log("77. automation off  ", disabled.enabled === false ? "disabled" : "STILL ON");
  if (disabled.enabled) process.exitCode = 1;

  // The portal can also create an employee's own request at AAL1: no action
  // token, channel=portal, no biometric evidence, still pending a decision.
  const portalApplyBody = {
    type: "casual",
    ...futureLeaveDates(leaveYear + 2),
    halfDay: false,
    reason: "Smoke test: portal self-service",
    clientRequestId: randomUUID(),
  };
  const portalApply = await call(
    "POST",
    "/leave/requests/portal",
    portalApplyBody,
    activated.accessToken,
  );
  console.log("78. portal apply    ", portalApply.status, `channel=${portalApply.channel}`);
  if (portalApply.channel !== "portal" || portalApply.status !== "pending") {
    process.exitCode = 1;
  }

  // The same idempotency key returns the original request, not a duplicate.
  const portalApplyReplay = await call(
    "POST",
    "/leave/requests/portal",
    portalApplyBody,
    activated.accessToken,
  );
  console.log(
    "79. portal replay   ",
    portalApplyReplay.id === portalApply.id ? "same request (expected)" : "DUPLICATE CREATED",
  );
  if (portalApplyReplay.id !== portalApply.id) process.exitCode = 1;

  // ------------------------------------------------ role-based access: remove

  await expectFailure("80. hr self remove ", () =>
    call("DELETE", `/employees/${hrCreated.employee.id}`, undefined, hrActivated.accessToken),
  );

  const removed = await call(
    "DELETE",
    `/employees/${plainEmployeeId}`,
    undefined,
    hrActivated.accessToken,
  );
  console.log("81. employee removed", removed.status);
  if (removed.status !== "suspended") process.exitCode = 1;

  await expectFailure("82. removed login   ", () =>
    call("POST", "/auth/login", { email: newEmail, password: newPassword, tenantSlug: "demo" }),
  );

  // The super admin can also remove, and their access token is dead on refresh.
  const hrRemoved = await call(
    "DELETE",
    `/employees/${hrCreated.employee.id}`,
    undefined,
    session.accessToken,
  );
  console.log("83. hr removed      ", hrRemoved.status);
  if (hrRemoved.status !== "suspended") process.exitCode = 1;

  await expectFailure("84. removed refresh", () =>
    call("POST", "/auth/refresh", { refreshToken: activated.refreshToken }),
  );

  if (process.exitCode !== 1) console.log("\nSMOKE OK");
}

main().catch((error) => {
  console.error("\nSMOKE FAILED:", error);
  process.exitCode = 1;
});
