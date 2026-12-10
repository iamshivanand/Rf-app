import { fromByteArray, toByteArray } from "base64-js";

export function bytesToBase64(bytes: Uint8Array): string {
  return fromByteArray(bytes);
}

export function base64ToBytes(value: string): Uint8Array {
  return toByteArray(value);
}

/** base64url without padding, as required by JWK and JWT. */
export function bytesToBase64Url(bytes: Uint8Array): string {
  return fromByteArray(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return toByteArray(padded.padEnd(Math.ceil(padded.length / 4) * 4, "="));
}
