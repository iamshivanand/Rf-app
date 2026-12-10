/**
 * The device signer contract.
 *
 * A signer owns a P-256 keypair and produces ECDSA/SHA-256 signatures over the
 * canonical step-up payload. The hardware implementation backs the key with
 * the Android Keystore and gates every use behind BiometricPrompt; the
 * software implementation exists for emulators and Expo Go.
 */
export interface PublicKeyRegistration {
  publicKeyJwk: JsonWebKey;
  hardwareBacked: boolean;
  keyAttestationChain?: string[];
}

export interface SignatureResult {
  signatureB64: string;
  signatureFormat: "der" | "ieee-p1363";
}

export interface DeviceSigner {
  readonly kind: "hardware" | "software";
  /** Create the keypair if needed and return the public half for registration. */
  ensureKey(): Promise<PublicKeyRegistration>;
  /** Sign the payload. Must require a biometric confirmation. */
  sign(payload: string, prompt: string): Promise<SignatureResult>;
  /** Destroy the key (device reset / sign-out on a shared device). */
  reset(): Promise<void>;
}
