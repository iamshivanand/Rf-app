import { randomBytes, timingSafeEqual } from "node:crypto";
import { sha256Hex } from "@rfapp/crypto";

/** No I, O, 0 or 1: these are read aloud and typed by hand. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GROUPS = 2;
const GROUP_SIZE = 4;

/** How long HR's invite code stays valid. */
export const INVITE_TTL_DAYS = 7;

/**
 * Human-readable one-time code, e.g. `K7QM-3XPD`.
 *
 * The code is only ever shown once, at creation time; the database stores its
 * SHA-256, so a leaked database dump does not hand out accounts.
 */
export function generateInviteCode(): string {
  const groups: string[] = [];
  for (let group = 0; group < GROUPS; group += 1) {
    const bytes = randomBytes(GROUP_SIZE);
    let chunk = "";
    for (const byte of bytes) chunk += ALPHABET[byte % ALPHABET.length];
    groups.push(chunk);
  }
  return groups.join("-");
}

/** Canonical form so `k7qm 3xpd` matches `K7QM-3XPD`. */
export function normalizeInviteCode(code: string): string {
  return code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function hashInviteCode(code: string): string {
  return sha256Hex(normalizeInviteCode(code));
}

export function inviteExpiryFrom(now = new Date()): Date {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** Constant-time comparison against the stored hash. */
export function inviteCodeMatches(code: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const candidate = Buffer.from(hashInviteCode(code), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
