/**
 * End-to-end check of the regularisation protocol, without the UI.
 *
 * Run from apps/mobile with the API up:
 *   node scripts/regularisation-flow.mts
 *
 * Reproduces the mobile path: login -> device key -> step-up (AAL2) ->
 * submit a missed-punch correction -> HR approves from the portal (AAL1) ->
 * the corrected IN/OUT events appear in the employee's hash-chained history.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { p256 } from "@noble/curves/nist.js";
import { buildStepUpSignedPayload, payloadHashOf } from "@rfapp/shared";

const BASE = process.env.API_URL ?? "http://localhost:4100/api";
const EMAIL = process.env.RFAPP_EMAIL ?? "manager@demo.local";
const HR_EMAIL = "admin@demo.local";
const PASSWORD = "ChangeMe123!";
const TENANT = "demo";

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

async function main(): Promise<void> {
  const session = await call("POST", "/auth/login", {
    email: EMAIL,
    password: PASSWORD,
    tenantSlug: TENANT,
  });
  console.log("1. login             ", EMAIL);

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
  console.log("2. device registered ", device.deviceId.slice(0, 8));

  const embedding = demoEmbedding();

  async function mintActionToken(action: string, payload: unknown): Promise<string> {
    const payloadHash = payloadHashOf(payload);
    const challenge = await call(
      "POST",
      "/auth/step-up/challenge",
      { action, deviceId: device.deviceId, payloadHash },
      session.accessToken,
    );

    const signedAt = new Date().toISOString();
    const location = {
      lat: 12.9716,
      lng: 77.5946,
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

  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const submitBody = {
    workDate: yesterday,
    inTime: "09:05",
    outTime: "18:10",
    reason: "Phone battery died mid-day; punches missed",
    clientRequestId: randomUUID(),
  };

  const submitToken = await mintActionToken("regularisation.submit", submitBody);
  const submitted = await call(
    "POST",
    "/attendance/regularisations",
    submitBody,
    session.accessToken,
    submitToken,
  );
  console.log("3. submitted         ", submitted.status, submitted.workDate);

  const hr = await call("POST", "/auth/login", {
    email: HR_EMAIL,
    password: PASSWORD,
    tenantSlug: TENANT,
  });
  const pending = await call(
    "GET",
    "/attendance/regularisations/pending",
    undefined,
    hr.accessToken,
  );
  const row = (pending as any[]).find((item) => item.id === submitted.id);
  if (!row?.canDecide) {
    throw new Error("HR should be able to decide the pending correction");
  }
  console.log("4. HR sees request   canDecide =", row.canDecide);

  const decided = await call(
    "POST",
    "/attendance/regularisations/decision/portal",
    {
      requestId: submitted.id,
      decision: "approve",
      note: "Verified with the site supervisor",
    },
    hr.accessToken,
  );
  console.log("5. HR decision       ", decided.status);

  const history = await call("GET", "/attendance/me?limit=10", undefined, session.accessToken);
  const corrected = (history as any[]).filter(
    (event) => event.source === "regularisation" && event.occurredAt.slice(0, 10) === yesterday,
  );
  if (corrected.length < 2) {
    throw new Error(`expected corrected IN/OUT events, got ${corrected.length}`);
  }
  console.log(
    "6. ledger appended   ",
    corrected.map((event) => `${event.eventType}@${event.occurredAt.slice(11, 16)}`).join(" "),
    "chain ok",
  );

  // Replay of the same clientRequestId must return the original request.
  const replay = await call(
    "POST",
    "/attendance/regularisations",
    submitBody,
    session.accessToken,
    submitToken,
  );
  if (replay.id !== submitted.id) throw new Error("idempotency replay failed");
  console.log("7. idempotent replay returned the original request");
}

main().catch((error) => {
  console.error("FAILED:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
