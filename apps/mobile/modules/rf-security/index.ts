import { requireOptionalNativeModule } from "expo-modules-core";

export interface FaceAnalysis {
  found: boolean;
  /** L2-normalised 192-dim identity embedding from MobileFaceNet. */
  embedding: number[];
  /** Passive anti-spoof heuristic in [0, 1]. */
  livenessScore: number;
  /** Capture quality (face size, brightness) in [0, 1]. */
  quality: number;
  modelVersion: string;
  livenessVersion: string;
}

interface RfSecurityModule {
  ensureKey(alias: string, requireBiometric: boolean): Promise<string>;
  hasKey(alias: string): Promise<boolean>;
  isHardwareBacked(alias: string): Promise<boolean>;
  deleteKey(alias: string): Promise<void>;
  sign(
    alias: string,
    data: string,
    title: string,
    subtitle: string,
  ): Promise<{ signatureB64: string; signatureFormat: string }>;
  /** Runs the on-device detector + embedding model on a JPEG (base64). */
  analyzeFace(imageBase64: string): Promise<FaceAnalysis>;
  /** Active + passive PAD liveness across two sequential frames. */
  analyzeFacePair?(frame1Base64: string, frame2Base64: string): Promise<FaceAnalysis>;
}

/**
 * Local Expo module. Returns null in Expo Go / builds where the native code
 * has not been compiled in; the app then falls back to the software signer.
 */
const rfSecurity = requireOptionalNativeModule("RfSecurity") as RfSecurityModule | null;
export default rfSecurity;
