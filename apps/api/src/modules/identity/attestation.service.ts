import { createHash, createPublicKey, type JsonWebKey, X509Certificate } from "node:crypto";
import { Injectable } from "@nestjs/common";
// Value import for Nest DI (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";
import type { AttestationLevel } from "@rfapp/shared";

export const ATTESTATION_CHALLENGE = "rfapp-device-key-v1";
const KEY_ATTESTATION_OID = "1.3.6.1.4.1.11129.2.1.17";

/**
 * Official Google Hardware Attestation Root CA SHA-256 fingerprints (lowercase hex).
 * Includes the 2016 RSA-4096, 2019 ECDSA P-384, and 2022 RSA/ECDSA roots.
 * Additional internal/test roots can be supplied via ATTESTATION_EXTRA_ROOT_SHA256.
 */
const GOOGLE_ATTESTATION_ROOT_SHA256 = new Set<string>([
  "e70b88f13c7d85386417f70b857e63628cf3e7b6a4e5b27f374fb0d7fb62b4d9",
  "f11859500a1936404258b7cb3a579867291568960f0d1a8d8974764c94b211a7",
  "a48b2d5a43269c0d8c7fd8a6cf68d8017f53c8b2df226e0c29b76dfbc346c042",
  "79917e649f7782e6e15e7f76bb594dc946c648e9a975a31736b1dfedfc0a4021",
]);

const LEVEL_RANK: Record<AttestationLevel, number> = {
  invalid: -1,
  none: 0,
  software: 1,
  tee: 2,
  strongbox: 3,
};

export interface AttestationOutcome {
  level: AttestationLevel;
  trustedRoot: boolean;
  challengeMatched: boolean;
  reason?: string;
}

interface DerNode {
  tag: number;
  headerLength: number;
  valueStart: number;
  valueEnd: number;
}

function readDerNode(buf: Uint8Array, offset: number): DerNode {
  if (offset >= buf.length) throw new Error("unexpected end of DER");
  const tag = buf[offset]!;
  let pos = offset + 1;
  if (pos >= buf.length) throw new Error("missing DER length");
  const firstLen = buf[pos++]!;
  let length = 0;
  if ((firstLen & 0x80) === 0) {
    length = firstLen;
  } else {
    const numBytes = firstLen & 0x7f;
    if (numBytes === 0 || numBytes > 4 || pos + numBytes > buf.length) {
      throw new Error("unsupported DER length");
    }
    for (let i = 0; i < numBytes; i += 1) {
      length = (length << 8) | buf[pos++]!;
    }
  }
  const valueStart = pos;
  const valueEnd = valueStart + length;
  if (valueEnd > buf.length) throw new Error("DER length exceeds buffer");
  return { tag, headerLength: valueStart - offset, valueStart, valueEnd };
}

function decodeOid(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const first = bytes[0]!;
  const arcs: number[] = [Math.floor(first / 40), first % 40];
  let value = 0;
  for (let i = 1; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      arcs.push(value);
      value = 0;
    }
  }
  return arcs.join(".");
}

function decodeDerInt(bytes: Uint8Array): number {
  let out = 0;
  for (const b of bytes) {
    out = (out << 8) | b;
  }
  return out;
}

function extractKeyDescription(certDer: Uint8Array): {
  securityLevel: number;
  challenge: string;
} | null {
  const certSeq = readDerNode(certDer, 0);
  if (certSeq.tag !== 0x30) return null;
  const tbsSeq = readDerNode(certDer, certSeq.valueStart);
  if (tbsSeq.tag !== 0x30) return null;

  let cursor = tbsSeq.valueStart;
  while (cursor < tbsSeq.valueEnd) {
    const field = readDerNode(certDer, cursor);
    if (field.tag === 0xa3) {
      const extList = readDerNode(certDer, field.valueStart);
      if (extList.tag !== 0x30) return null;
      let extCursor = extList.valueStart;
      while (extCursor < extList.valueEnd) {
        const ext = readDerNode(certDer, extCursor);
        if (ext.tag === 0x30) {
          const oidNode = readDerNode(certDer, ext.valueStart);
          if (oidNode.tag === 0x06) {
            const oid = decodeOid(certDer.subarray(oidNode.valueStart, oidNode.valueEnd));
            if (oid === KEY_ATTESTATION_OID) {
              let next = oidNode.valueEnd;
              let valNode = readDerNode(certDer, next);
              if (valNode.tag === 0x01) {
                next = valNode.valueEnd;
                valNode = readDerNode(certDer, next);
              }
              if (valNode.tag !== 0x04) return null;
              const kdBytes = certDer.subarray(valNode.valueStart, valNode.valueEnd);
              const kdSeq = readDerNode(kdBytes, 0);
              if (kdSeq.tag !== 0x30) return null;
              let kPos = kdSeq.valueStart;
              const attVersion = readDerNode(kdBytes, kPos);
              kPos = attVersion.valueEnd;
              const attLevel = readDerNode(kdBytes, kPos);
              kPos = attLevel.valueEnd;
              const kmVersion = readDerNode(kdBytes, kPos);
              kPos = kmVersion.valueEnd;
              const kmLevel = readDerNode(kdBytes, kPos);
              kPos = kmLevel.valueEnd;
              const challengeNode = readDerNode(kdBytes, kPos);
              const securityLevel = decodeDerInt(
                kdBytes.subarray(attLevel.valueStart, attLevel.valueEnd),
              );
              const challenge = Buffer.from(
                kdBytes.subarray(challengeNode.valueStart, challengeNode.valueEnd),
              ).toString("utf8");
              return { securityLevel, challenge };
            }
          }
        }
        extCursor = ext.valueEnd;
      }
    }
    cursor = field.valueEnd;
  }
  return null;
}

@Injectable()
export class AttestationService {
  constructor(private readonly config: ConfigService) {}

  verifyChain(
    chain: readonly string[] | null | undefined,
    publicKeyJwk: Record<string, unknown>,
  ): AttestationOutcome {
    if (!chain || chain.length === 0) {
      return { level: "none", trustedRoot: false, challengeMatched: false };
    }

    let certs: X509Certificate[];
    try {
      certs = chain.map((b64) => new X509Certificate(Buffer.from(b64, "base64")));
    } catch {
      return {
        level: "invalid",
        trustedRoot: false,
        challengeMatched: false,
        reason: "malformed attestation certificate in chain",
      };
    }

    const now = Date.now();
    for (let i = 0; i < certs.length; i += 1) {
      const cert = certs[i]!;
      const validFrom = Date.parse(cert.validFrom);
      const validTo = Date.parse(cert.validTo);
      if (
        !Number.isFinite(validFrom) ||
        !Number.isFinite(validTo) ||
        now < validFrom ||
        now > validTo
      ) {
        return {
          level: "invalid",
          trustedRoot: false,
          challengeMatched: false,
          reason: `certificate ${i} is outside its validity window`,
        };
      }
      if (i + 1 < certs.length) {
        const issuer = certs[i + 1]!;
        if (!cert.verify(issuer.publicKey)) {
          return {
            level: "invalid",
            trustedRoot: false,
            challengeMatched: false,
            reason: `certificate ${i} signature verification failed`,
          };
        }
      }
    }

    const leaf = certs[0]!;
    try {
      const expectedSpki = createPublicKey({
        key: publicKeyJwk as JsonWebKey,
        format: "jwk",
      }).export({ type: "spki", format: "der" });
      const leafSpki = leaf.publicKey.export({ type: "spki", format: "der" });
      if (!expectedSpki.equals(leafSpki)) {
        return {
          level: "invalid",
          trustedRoot: false,
          challengeMatched: false,
          reason: "attestation leaf public key does not match registered JWK",
        };
      }
    } catch {
      return {
        level: "invalid",
        trustedRoot: false,
        challengeMatched: false,
        reason: "could not compare leaf public key with JWK",
      };
    }

    const root = certs[certs.length - 1]!;
    const rootSha256 = createHash("sha256").update(root.raw).digest("hex").toLowerCase();
    const extraRoots = (this.config.get<string>("ATTESTATION_EXTRA_ROOT_SHA256") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const trustedRoot =
      GOOGLE_ATTESTATION_ROOT_SHA256.has(rootSha256) || extraRoots.includes(rootSha256);

    const keyDesc = extractKeyDescription(new Uint8Array(leaf.raw));
    if (!keyDesc) {
      return {
        level: "invalid",
        trustedRoot,
        challengeMatched: false,
        reason: "missing Android Key Attestation KeyDescription extension",
      };
    }
    if (keyDesc.challenge !== ATTESTATION_CHALLENGE) {
      return {
        level: "invalid",
        trustedRoot,
        challengeMatched: false,
        reason: "attestation challenge mismatch",
      };
    }

    const level: AttestationLevel =
      keyDesc.securityLevel === 2 ? "strongbox" : keyDesc.securityLevel === 1 ? "tee" : "software";

    return { level, trustedRoot, challengeMatched: true };
  }

  meetsPolicy(outcome: AttestationOutcome): { ok: boolean; reason?: string } {
    if (outcome.level === "invalid") {
      return { ok: false, reason: outcome.reason ?? "invalid key attestation chain" };
    }
    const minLevel =
      (this.config.get<AttestationLevel>("ATTESTATION_MIN_LEVEL") as
        | AttestationLevel
        | undefined) ?? "none";
    if ((LEVEL_RANK[outcome.level] ?? -1) < (LEVEL_RANK[minLevel] ?? 0)) {
      return {
        ok: false,
        reason: `device attestation level '${outcome.level}' is below required '${minLevel}'`,
      };
    }
    const requireTrustedRoot =
      this.config.get<boolean>("ATTESTATION_REQUIRE_TRUSTED_ROOT") ?? false;
    if (requireTrustedRoot && !outcome.trustedRoot) {
      return { ok: false, reason: "attestation root CA is not trusted" };
    }
    return { ok: true };
  }
}
