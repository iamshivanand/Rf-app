import { z } from "zod";
import { AssuranceLevel, ProtectedAction } from "./aal.js";

/** Hex-encoded SHA-256 digest. */
export const Sha256Hex = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "expected a 64-char lowercase hex sha256 digest");

export const Uuid = z.string().uuid();

/** ISO-8601 date-time. Kept as a refine so it works on Zod 3 and 4 alike. */
export const IsoDateTime = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "expected an ISO-8601 date-time");

/**
 * Location proof captured on the device and signed as part of the assertion.
 * Every field here is attacker-controlled until the server validates it, so
 * the server must independently check geofence membership and mock flags.
 */
export const LocationProof = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().nonnegative().max(10_000),
  /** BSSID of the connected Wi-Fi AP, if any. Strongest cheap presence signal. */
  bssid: z.string().max(64).nullish(),
  /** Optional BLE beacon identifier. */
  beaconId: z.string().max(128).nullish(),
  /** OS-level mock-location flag. A true value is an automatic reject. */
  isMocked: z.boolean().default(false),
  capturedAt: IsoDateTime,
});

export type LocationProof = z.infer<typeof LocationProof>;

/** The signed assertion produced by the device's hardware-backed key. */
export const DeviceAssertion = z.object({
  deviceId: Uuid,
  /** ECDSA P-256 / SHA-256 signature, base64. */
  signatureB64: z.string().min(1),
  /** DER (Android default) or ieee-p1363. */
  signatureFormat: z.enum(["der", "ieee-p1363"]).default("der"),
  signedAt: IsoDateTime,
  /**
   * Liveness score produced by the on-device passive anti-spoof model (0..1).
   * The server applies its own threshold and treats this as one signal among
   * several, never as the sole proof of presence.
   */
  livenessScore: z.number().min(0).max(1),
});

export type DeviceAssertion = z.infer<typeof DeviceAssertion>;

export const StepUpChallengeRequest = z.object({
  action: z.string().min(1),
  /** The device the step-up is bound to. Must belong to the caller. */
  deviceId: Uuid,
  /** sha256 of the canonical request body this step-up will authorise. */
  payloadHash: Sha256Hex,
});

export type StepUpChallengeRequest = z.infer<typeof StepUpChallengeRequest>;

export const StepUpChallengeResponse = z.object({
  challengeId: Uuid,
  nonce: z.string().min(16),
  expiresAt: IsoDateTime,
  requiredAal: z.union([z.literal(AssuranceLevel.AAL1), z.literal(AssuranceLevel.AAL2)]),
  locationPolicy: z.enum(["none", "record_only", "geofence_required"]),
  selfieRequired: z.boolean(),
});

export type StepUpChallengeResponse = z.infer<typeof StepUpChallengeResponse>;

export const StepUpVerifyRequest = z.object({
  challengeId: Uuid,
  /** Echoed back so the server can reconstruct the exact signed payload. */
  nonce: z.string().min(16),
  assertion: DeviceAssertion,
  /**
   * L2-normalised face embedding produced ON DEVICE by the face model.
   * The server never needs the raw image to do a 1:1 match.
   */
  faceEmbedding: z.array(z.number().finite()).min(64).max(2048),
  /** Optional selfie for audit/retention. Discarded per tenant retention policy. */
  selfieB64: z.string().min(1).max(8_000_000).nullish(),
  location: LocationProof,
  /** Play Integrity token, verified server-side. */
  integrityToken: z.string().nullish(),
});

export type StepUpVerifyRequest = z.infer<typeof StepUpVerifyRequest>;

export const StepUpVerifyResponse = z.object({
  /** Short-lived, single-use, bound to the payload hash. */
  actionToken: z.string().min(1),
  expiresAt: IsoDateTime,
  aal: z.number().int().min(1).max(2),
});

export type StepUpVerifyResponse = z.infer<typeof StepUpVerifyResponse>;

export const LoginRequest = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(256),
  /** Required when the same email exists in more than one tenant. */
  tenantSlug: z.string().min(1).max(64).optional(),
});

export type LoginRequest = z.infer<typeof LoginRequest>;

export const ForgotPasswordRequest = z.object({
  email: z.string().email(),
  tenantSlug: z.string().min(1).max(64).optional(),
});

export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

export const ResetPasswordRequest = z.object({
  email: z.string().email(),
  code: z.string().min(6).max(64),
  newPassword: z.string().min(8).max(256),
  tenantSlug: z.string().min(1).max(64).optional(),
});

export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export const ChangePasswordRequest = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(8).max(256),
});

export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequest>;

export const TokenPair = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  accessExpiresAt: IsoDateTime,
  refreshExpiresAt: IsoDateTime,
  aal: z.number().int().min(1).max(2),
});

export type TokenPair = z.infer<typeof TokenPair>;

export const RefreshRequest = z.object({
  refreshToken: z.string().min(1),
});

export type RefreshRequest = z.infer<typeof RefreshRequest>;

export const ACTION_HEADER = "x-action-token" as const;

export const AttestationLevel = z.enum(["strongbox", "tee", "software", "none", "invalid"]);
export type AttestationLevel = z.infer<typeof AttestationLevel>;

export const DeviceRegisterRequest = z.object({
  /** Device platform. */
  platform: z.enum(["android", "ios"]).default("android"),
  /** EC P-256 public key exported from the Android Keystore / iOS Secure Enclave. */
  publicKeyJwk: z.record(z.string(), z.unknown()),
  /** Android Key Attestation certificate chain, base64 DER, leaf first. */
  keyAttestationChain: z.array(z.string()).nullish(),
  hardwareBacked: z.boolean().default(false),
  playIntegrityToken: z.string().min(10).max(16_384).nullish(),
});

export type DeviceRegisterRequest = z.infer<typeof DeviceRegisterRequest>;

export const FaceEnrollRequest = z.object({
  /** L2-normalised embedding from the on-device face model. */
  embedding: z.array(z.number().finite()).min(64).max(2048),
  modelVersion: z.string().min(1).max(64),
  quality: z.number().min(0).max(1).optional(),
});

export type FaceEnrollRequest = z.infer<typeof FaceEnrollRequest>;

export function actionOf(value: string): ProtectedAction | null {
  return Object.values(ProtectedAction).includes(value as ProtectedAction)
    ? (value as ProtectedAction)
    : null;
}
