/**
 * End-to-end check of the mobile client's protocol, without the UI.
 *
 * Run from apps/mobile with the API up:
 *   node scripts/e2e-mobile-flow.mts
 *
 * It reproduces exactly what the app does:
 *   login → register device key → challenge → location → face embedding →
 *   canonical signed payload (@rfapp/shared) → ECDSA P-256 (noble) →
 *   verify → punch with X-Action-Token → tamper + replay rejection →
 *   leave apply → leave cancel.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { p256 } from "@noble/curves/nist.js";
import { buildStepUpSignedPayload, payloadHashOf } from "@rfapp/shared";

const BASE = process.env.API_URL ?? "http://localhost:4100/api";
const EMAIL = "admin@demo.local";
const PASSWORD = "ChangeMe123!";
const TENANT = "demo";
const SITE = { lat: 12.9716, lng: 77.5946 };

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function demoEmbedding(seed = 42, dimensions = 512): number[] {
  let state = seed >>> 0;
  const values: number[] = [];
  for (let index = 0; index < dimensions; index += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    values.push(state / 4_294_967_296 - 0.5);
  }
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) || 1;
  return values.map((value) => value / norm);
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

/** A date far in the future, unique per run, so repeat runs never overlap. */
function futureLeaveDates(): { fromDate: string; toDate: string } {
  // Leave is charged in working days, so the pair must be two consecutive
  // weekdays — a Sat+Sun pair would be rejected as "nothing to charge".
  const startDay = 1 + Math.floor(Math.random() * 300);
  for (let day = startDay; day < 355; day += 1) {
    const from = new Date(Date.UTC(2030, 0, day));
    const to = new Date(Date.UTC(2030, 0, day + 1));
    const fromOk = from.getUTCDay() !== 0 && from.getUTCDay() !== 6;
    const toOk = to.getUTCDay() !== 0 && to.getUTCDay() !== 6;
    if (fromOk && toOk) {
      return { fromDate: from.toISOString().slice(0, 10), toDate: to.toISOString().slice(0, 10) };
    }
  }
  throw new Error("no weekday pair found");
}

async function main(): Promise<void> {
  const session = await call("POST", "/auth/login", {
    email: EMAIL,
    password: PASSWORD,
    tenantSlug: TENANT,
  });
  console.log("1. login             aal =", session.aal);

  const { secretKey } = p256.keygen(randomBytes(48));
  const publicKey = p256.getPublicKey(secretKey, false);
  const publicKeyJwk = {
    kty: "EC",
    crv: "P-256",
    x: base64Url(publicKey.slice(1, 33)),
    y: base64Url(publicKey.slice(33, 65)),
    ext: true,
    key_ops: ["verify"],
  };

  const device = await call(
    "POST",
    "/devices/register",
    { publicKeyJwk, hardwareBacked: false, keyAttestationChain: null },
    session.accessToken,
  );
  console.log("2. device registered", device.deviceId.slice(0, 8));

  const embedding = demoEmbedding();

  /** Challenge → sign → verify, exactly like src/lib/stepup.ts. */
  async function mintActionToken(action: string, payload: unknown, at = SITE): Promise<string> {
    const payloadHash = payloadHashOf(payload);
    const challenge = await call(
      "POST",
      "/auth/step-up/challenge",
      { action, deviceId: device.deviceId, payloadHash },
      session.accessToken,
    );

    const signedAt = new Date().toISOString();
    const location = {
      lat: at.lat,
      lng: at.lng,
      accuracyMeters: 6,
      bssid: null,
      beaconId: null,
      isMocked: false,
      capturedAt: signedAt,
    };
    const livenessScore = 0.97;

    const signedPayload = buildStepUpSignedPayload({
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      payloadHash,
      deviceId: device.deviceId,
      signedAt,
      location,
      livenessScore,
      faceEmbedding: embedding,
    });

    const signature = p256.sign(new TextEncoder().encode(signedPayload), secretKey, {
      prehash: true,
      lowS: true,
      format: "compact",
    });

    const verified = await call(
      "POST",
      "/auth/step-up/verify",
      {
        challengeId: challenge.challengeId,
        nonce: challenge.nonce,
        assertion: {
          deviceId: device.deviceId,
          signatureB64: Buffer.from(signature).toString("base64"),
          signatureFormat: "ieee-p1363",
          signedAt,
          livenessScore,
        },
        faceEmbedding: embedding,
        location,
      },
      session.accessToken,
    );

    return verified.actionToken;
  }

  const punchBody = {
    type: "IN",
    clientEventId: randomUUID(),
    occurredAt: new Date().toISOString(),
  };
  const punchToken = await mintActionToken("attendance.punch", punchBody);
  console.log("3. step-up verified  token minted");

  const punch = await call("POST", "/attendance/punch", punchBody, session.accessToken, punchToken);
  console.log("4. punch recorded    hash =", punch.hash.slice(0, 16));

  try {
    await call(
      "POST",
      "/attendance/punch",
      { ...punchBody, type: "OUT" },
      session.accessToken,
      punchToken,
    );
    console.error("5. tamper test       UNEXPECTED SUCCESS");
    process.exitCode = 1;
  } catch {
    console.log("5. tamper test       rejected (expected)");
  }

  try {
    await call("POST", "/attendance/punch", punchBody, session.accessToken, punchToken);
    console.error("6. replay test       UNEXPECTED SUCCESS");
    process.exitCode = 1;
  } catch {
    console.log("6. replay test       rejected (expected)");
  }

  // ---------------------------------------------------------------- leave
  // Leave is `record_only` for location, so applying from home must work.
  const atHome = { lat: 0, lng: 0 };

  const { fromDate, toDate } = futureLeaveDates();
  const applyBody = {
    type: "casual",
    fromDate,
    toDate,
    halfDay: false,
    reason: "Mobile flow: family event",
    clientRequestId: randomUUID(),
  };
  const applyToken = await mintActionToken("leave.apply", applyBody, atHome);
  const applied = await call("POST", "/leave/requests", applyBody, session.accessToken, applyToken);
  console.log(
    "7. leave applied     ",
    applied.status,
    `${applied.fromDate}..${applied.toDate}`,
    `${applied.days}d`,
  );

  const cancelBody = { requestId: applied.id, reason: "Mobile flow cleanup" };
  const cancelToken = await mintActionToken("leave.cancel", cancelBody, atHome);
  const cancelled = await call(
    "POST",
    "/leave/requests/cancel",
    cancelBody,
    session.accessToken,
    cancelToken,
  );
  console.log("8. leave cancelled   ", cancelled.status);

  try {
    await call("POST", "/leave/requests/cancel", cancelBody, session.accessToken, cancelToken);
    console.error("9. cancel replay     UNEXPECTED SUCCESS");
    process.exitCode = 1;
  } catch {
    console.log("9. cancel replay     rejected (expected)");
  }

  if (!process.exitCode) console.log("\nMOBILE FLOW OK");
}

main().catch((error) => {
  console.error("\nMOBILE FLOW FAILED:", error);
  process.exitCode = 1;
});
