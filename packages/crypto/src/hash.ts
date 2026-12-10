import { createHash, timingSafeEqual } from "node:crypto";
import { sha256Hex as sharedSha256Hex } from "@rfapp/shared";

/** Single shared implementation, so device and server digests always match. */
export function sha256Hex(input: string): string {
  return sharedSha256Hex(input);
}

export function sha256Base64(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("base64");
}

/** Constant-time comparison for hex digests of equal length. */
export function digestsEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}
