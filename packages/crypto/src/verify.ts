import { createPublicKey, verify } from "node:crypto";

/** Minimal JWK shape for an EC public key (P-256). */
export interface PublicJwk {
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  [key: string]: unknown;
}

export type SignatureFormat = "der" | "ieee-p1363";

export interface VerifyEcdsaParams {
  publicKeyJwk: PublicJwk;
  /** The exact canonical string that was signed. */
  data: string;
  /** Base64-encoded signature. */
  signatureB64: string;
  /** Android Keystore emits DER by default; P1363 is supported as a fallback. */
  format?: SignatureFormat;
}

/**
 * Verify an ECDSA P-256 / SHA-256 signature produced by an Android Keystore key.
 *
 * Tries the declared encoding first, then the other one. Accepting both is
 * deliberate: vendors differ, and a false negative here means a legitimate
 * employee cannot punch in.
 */
export function verifyEcdsaP256(params: VerifyEcdsaParams): boolean {
  const { publicKeyJwk, data, signatureB64 } = params;
  if (publicKeyJwk.kty !== "EC" || publicKeyJwk.crv !== "P-256") {
    return false;
  }
  let key: ReturnType<typeof createPublicKey>;
  try {
    key = createPublicKey({ key: publicKeyJwk as never, format: "jwk" });
  } catch {
    return false;
  }

  let signature: Buffer;
  try {
    signature = Buffer.from(signatureB64, "base64");
  } catch {
    return false;
  }
  if (signature.length === 0) return false;

  const formats: SignatureFormat[] = params.format
    ? [params.format, params.format === "der" ? "ieee-p1363" : "der"]
    : ["der", "ieee-p1363"];

  const payload = Buffer.from(data, "utf8");

  for (const dsaEncoding of formats) {
    try {
      if (verify("sha256", payload, { key, dsaEncoding }, signature)) {
        return true;
      }
    } catch {
      // try the next encoding
    }
  }
  return false;
}

/** Export a KeyObject as a plain JWK, for device registration responses. */
export function keyObjectToJwk(key: ReturnType<typeof createPublicKey>): PublicJwk {
  return key.export({ format: "jwk" }) as unknown as PublicJwk;
}
