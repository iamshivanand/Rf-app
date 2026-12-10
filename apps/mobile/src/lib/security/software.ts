import { p256 } from "@noble/curves/nist.js";
import * as Crypto from "expo-crypto";
import { base64ToBytes, bytesToBase64, bytesToBase64Url } from "../base64";
import { requireBiometric } from "../biometrics";
import { type SoftwareKeyMaterial, softwareKeyStore } from "../session";
import type { DeviceSigner, PublicKeyRegistration, SignatureResult } from "./types";

function jwkFromSecretKey(secretKey: Uint8Array): JsonWebKey {
  // 0x04 || X (32 bytes) || Y (32 bytes)
  const publicKey = p256.getPublicKey(secretKey, false);
  const x = publicKey.slice(1, 33);
  const y = publicKey.slice(33, 65);
  return {
    kty: "EC",
    crv: "P-256",
    x: bytesToBase64Url(x),
    y: bytesToBase64Url(y),
    ext: true,
    key_ops: ["verify"],
  };
}

/**
 * Software-backed signer for emulators and Expo Go.
 *
 * The private key lives in SecureStore and is not hardware-isolated, so it is
 * registered with `hardwareBacked: false`. Production builds must use the
 * RFSecurity native module instead.
 */
export class SoftwareSigner implements DeviceSigner {
  readonly kind = "software" as const;

  private async load(): Promise<SoftwareKeyMaterial | null> {
    return softwareKeyStore.read();
  }

  async ensureKey(): Promise<PublicKeyRegistration> {
    const existing = await this.load();
    if (existing) {
      return { publicKeyJwk: existing.publicKeyJwk, hardwareBacked: false };
    }

    // Seed from the OS CSPRNG so we never depend on a global crypto polyfill.
    // noble's keygen seed is 48 bytes (it hashes the material).
    const { secretKey } = p256.keygen(Crypto.getRandomBytes(48));
    const material: SoftwareKeyMaterial = {
      secretKeyB64: bytesToBase64(secretKey),
      publicKeyJwk: jwkFromSecretKey(secretKey),
    };
    await softwareKeyStore.write(material);
    return { publicKeyJwk: material.publicKeyJwk, hardwareBacked: false };
  }

  async sign(payload: string, prompt: string): Promise<SignatureResult> {
    await requireBiometric(prompt);

    const material = await this.load();
    if (!material) {
      throw new Error("No signing key on this device. Sign in again to create one.");
    }

    const secretKey = base64ToBytes(material.secretKeyB64);
    // prehash: true → SHA-256 over the UTF-8 payload, matching the server's
    // verify("sha256", payload). compact → 64-byte r||s (ieee-p1363).
    const signature = p256.sign(new TextEncoder().encode(payload), secretKey, {
      prehash: true,
      lowS: true,
      format: "compact",
    });

    return { signatureB64: bytesToBase64(signature), signatureFormat: "ieee-p1363" };
  }

  async reset(): Promise<void> {
    await softwareKeyStore.clear();
  }
}
