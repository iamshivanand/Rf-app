import { requireOptionalNativeModule } from "expo-modules-core";
import type { DeviceSigner, PublicKeyRegistration, SignatureResult } from "./types";

/**
 * Shape of the local Expo module in `modules/rf-security`.
 * The Kotlin side returns the JWK as a JSON string to avoid deep type mapping.
 */
interface RfSecurityNative {
  ensureKey(alias: string, requireBiometric: boolean): Promise<string>;
  sign(
    alias: string,
    data: string,
    title: string,
    subtitle: string,
  ): Promise<{ signatureB64: string; signatureFormat: string }>;
  hasKey(alias: string): Promise<boolean>;
  deleteKey(alias: string): Promise<void>;
  isHardwareBacked(alias: string): Promise<boolean>;
}

const ALIAS = "rfapp.device.signing.v1";

interface EnsureKeyPayload {
  publicKeyJwk: JsonWebKey;
  hardwareBacked: boolean;
  attestationChain?: string[];
}

export function nativeSignerAvailable(): boolean {
  return requireOptionalNativeModule("RfSecurity") != null;
}

/**
 * Hardware-backed signer: the private key never leaves the Android Keystore
 * and every signature requires a fresh BiometricPrompt authorisation.
 */
export class HardwareSigner implements DeviceSigner {
  readonly kind = "hardware" as const;

  private get module(): RfSecurityNative {
    const found = requireOptionalNativeModule("RfSecurity") as unknown as RfSecurityNative | null;
    if (!found) {
      throw new Error("RFSecurity native module is not linked in this build.");
    }
    return found;
  }

  async ensureKey(): Promise<PublicKeyRegistration> {
    const raw = await this.module.ensureKey(ALIAS, true);
    const parsed = JSON.parse(raw) as EnsureKeyPayload;
    return {
      publicKeyJwk: parsed.publicKeyJwk,
      hardwareBacked: parsed.hardwareBacked,
      keyAttestationChain: parsed.attestationChain,
    };
  }

  async sign(payload: string, prompt: string): Promise<SignatureResult> {
    const result = await this.module.sign(
      ALIAS,
      payload,
      prompt,
      "Confirm your identity to continue",
    );
    return {
      signatureB64: result.signatureB64,
      signatureFormat: result.signatureFormat === "ieee-p1363" ? "ieee-p1363" : "der",
    };
  }

  async reset(): Promise<void> {
    await this.module.deleteKey(ALIAS);
  }
}
