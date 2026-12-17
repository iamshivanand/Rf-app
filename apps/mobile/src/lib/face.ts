import { router } from "expo-router";
import RfSecurity, { type FaceAnalysis } from "../../modules/rf-security";

export interface FaceProof {
  /** L2-normalised embedding from the on-device face model. */
  embedding: number[];
  /** Passive anti-spoof score in [0, 1]. */
  livenessScore: number;
  /** Optional JPEG/WebP selfie, base64. Server retention policy decides storage. */
  selfieB64?: string;
  modelVersion: string;
}

/** True when the compiled native face engine is present in this build. */
export function hasNativeFaceEngine(): boolean {
  return RfSecurity !== null && typeof RfSecurity?.analyzeFace === "function";
}

/**
 * Run the on-device pipeline (BlazeFace detector -> aligned crop ->
 * MobileFaceNet embedding -> passive liveness heuristic) on a JPEG.
 */
export async function analyzeFace(imageBase64: string): Promise<FaceAnalysis> {
  if (!RfSecurity) {
    throw new Error(
      "The face engine is not compiled into this build. Use a development build, not Expo Go.",
    );
  }
  return RfSecurity.analyzeFace(imageBase64);
}

export async function analyzeFacePair(
  frame1Base64: string,
  frame2Base64: string,
): Promise<FaceAnalysis> {
  if (!RfSecurity) {
    throw new Error(
      "The face engine is not compiled into this build. Use a development build, not Expo Go.",
    );
  }
  if (typeof RfSecurity.analyzeFacePair === "function") {
    return RfSecurity.analyzeFacePair(frame1Base64, frame2Base64);
  }
  return RfSecurity.analyzeFace(frame2Base64);
}

let pending: {
  resolve: (proof: FaceProof) => void;
  reject: (error: Error) => void;
} | null = null;

/**
 * Ask the UI to run the face check. The camera screen resolves the promise.
 *
 * The step-up orchestrator awaits this, so the signed payload always includes
 * the exact embedding and liveness score captured for this action.
 */
export function requestFaceProof(): Promise<FaceProof> {
  if (pending) {
    pending.reject(new Error("A face check was already in progress."));
    pending = null;
  }

  return new Promise<FaceProof>((resolve, reject) => {
    pending = { resolve, reject };
    router.push("/face-check");
  });
}

export function completeFaceProof(proof: FaceProof): void {
  const current = pending;
  pending = null;
  current?.resolve(proof);
}

export function hasPendingFaceProof(): boolean {
  return pending !== null;
}

export function cancelFaceProof(reason = "Face check cancelled."): void {
  const current = pending;
  pending = null;
  current?.reject(new Error(reason));
}

/**
 * DEV SHIM (demo builds only).
 *
 * `db:seed` writes a deterministic 512-dimension template for the demo user so
 * the protocol scripts can exercise the full AAL2 flow without a camera. This
 * shim must never ship enabled in a production build; the server compares
 * against whatever was enrolled, so a mismatch fails closed.
 */
export function demoEmbedding(seed = 42, dimensions = 512): number[] {
  let state = seed >>> 0;
  const values: number[] = [];
  for (let index = 0; index < dimensions; index += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    values.push(state / 4_294_967_296 - 0.5);
  }
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) || 1;
  return values.map((value) => value / norm);
}

export const DEMO_FACE_MODEL = "demo-seed-v1";
