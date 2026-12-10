import type { LocationProof } from "./auth.js";
import { canonicalJson } from "./canonical.js";
import { sha256Hex } from "./sha256.js";

export interface StepUpSignedPayloadInput {
  challengeId: string;
  nonce: string;
  payloadHash: string;
  deviceId: string;
  signedAt: string;
  location: LocationProof;
  livenessScore: number;
  faceEmbedding: number[];
}

/** Digest of the embedding, so the signature binds the biometric output. */
export function faceEmbeddingDigest(embedding: readonly number[]): string {
  return sha256Hex(canonicalJson(embedding));
}

/**
 * The exact canonical string the device signs for a step-up.
 *
 * Lives in the shared package so the Android client and the server cannot
 * drift: if the bytes differ by one character, every signature fails.
 */
export function buildStepUpSignedPayload(input: StepUpSignedPayloadInput): string {
  return canonicalJson({
    challengeId: input.challengeId,
    nonce: input.nonce,
    payloadHash: input.payloadHash,
    deviceId: input.deviceId,
    signedAt: input.signedAt,
    location: input.location,
    livenessScore: input.livenessScore,
    faceEmbeddingDigest: faceEmbeddingDigest(input.faceEmbedding),
  });
}

/** Hash of a request body, used to bind an action token to one exact mutation. */
export function payloadHashOf(body: unknown): string {
  return sha256Hex(canonicalJson(body ?? {}));
}
