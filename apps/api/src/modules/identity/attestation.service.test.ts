import { createHash, generateKeyPairSync, sign } from "node:crypto";
import type { ConfigService } from "@nestjs/config";
import { describe, expect, it } from "vitest";
import { ATTESTATION_CHALLENGE, AttestationService } from "./attestation.service.js";

function derLen(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derInt(value: number): Buffer {
  if (value === 0) return derTlv(0x02, Buffer.from([0]));
  const bytes: number[] = [];
  let n = value;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  if ((bytes[0]! & 0x80) !== 0) bytes.unshift(0);
  return derTlv(0x02, Buffer.from(bytes));
}

function derEnum(value: number): Buffer {
  return derTlv(0x0a, Buffer.from([value]));
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mi = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return derTlv(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, "ascii"));
}

function buildKeyDescription(securityLevel: number, challenge: string): Buffer {
  return derTlv(
    0x30,
    Buffer.concat([
      derInt(200),
      derEnum(securityLevel),
      derInt(200),
      derEnum(securityLevel),
      derTlv(0x04, Buffer.from(challenge, "utf8")),
      derTlv(0x04, Buffer.alloc(0)),
      derTlv(0x30, Buffer.alloc(0)),
      derTlv(0x30, Buffer.alloc(0)),
    ]),
  );
}

// OID 1.3.6.1.4.1.11129.2.1.17 (Android Key Attestation)
const ATT_OID_BYTES = Buffer.from([0x2b, 0x06, 0x01, 0x04, 0x01, 0xd6, 0x79, 0x02, 0x01, 0x11]);
// OID 1.2.840.10045.4.3.2 (ecdsa-with-SHA256)
const ECDSA_SHA256_ALG = derTlv(
  0x30,
  derTlv(0x06, Buffer.from([0x2a, 0x86, 0x48, 0xce, 0x3d, 0x04, 0x03, 0x02])),
);
// OID 2.5.4.3 (CN)
const CN_ATTR = derTlv(
  0x30,
  Buffer.concat([
    derTlv(0x06, Buffer.from([0x55, 0x04, 0x03])),
    derTlv(0x0c, Buffer.from("RFApp Test", "utf8")),
  ]),
);
const NAME_SEQ = derTlv(0x30, derTlv(0x31, CN_ATTR));

function signCert(params: {
  subjectSpki: Buffer;
  issuerPrivateKey: ReturnType<typeof generateKeyPairSync>["privateKey"];
  notBefore: Date;
  notAfter: Date;
  extensions?: Buffer[];
}): string {
  const fields: Buffer[] = [
    derTlv(0xa0, derInt(2)), // v3
    derInt(1),
    ECDSA_SHA256_ALG,
    NAME_SEQ,
    derTlv(0x30, Buffer.concat([derUtcTime(params.notBefore), derUtcTime(params.notAfter)])),
    NAME_SEQ,
    params.subjectSpki,
  ];
  if (params.extensions && params.extensions.length > 0) {
    fields.push(derTlv(0xa3, derTlv(0x30, Buffer.concat(params.extensions))));
  }
  const tbs = derTlv(0x30, Buffer.concat(fields));
  const sig = sign("sha256", tbs, params.issuerPrivateKey);
  const sigBitString = derTlv(0x03, Buffer.concat([Buffer.from([0x00]), sig]));
  return derTlv(0x30, Buffer.concat([tbs, ECDSA_SHA256_ALG, sigBitString])).toString("base64");
}

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService {
  return {
    get: <T>(key: string) => overrides[key] as T,
  } as unknown as ConfigService;
}

describe("AttestationService", () => {
  const now = new Date();
  const validFrom = new Date(now.getTime() - 60_000);
  const validTo = new Date(now.getTime() + 86_400_000);

  it("returns none when no certificate chain is provided", () => {
    const svc = new AttestationService(makeConfig());
    const leaf = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = leaf.publicKey.export({ format: "jwk" }) as Record<string, unknown>;
    const outcome = svc.verifyChain(null, jwk);
    expect(outcome.level).toBe("none");
    expect(svc.meetsPolicy(outcome).ok).toBe(true);
  });

  it("verifies a valid strongbox attestation chain and trusted root", () => {
    const root = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const leaf = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const rootSpki = root.publicKey.export({ type: "spki", format: "der" });
    const leafSpki = leaf.publicKey.export({ type: "spki", format: "der" });
    const leafJwk = leaf.publicKey.export({ format: "jwk" }) as Record<string, unknown>;

    const rootCert = signCert({
      subjectSpki: rootSpki,
      issuerPrivateKey: root.privateKey,
      notBefore: validFrom,
      notAfter: validTo,
    });
    const ext = derTlv(
      0x30,
      Buffer.concat([
        derTlv(0x06, ATT_OID_BYTES),
        derTlv(0x04, buildKeyDescription(2, ATTESTATION_CHALLENGE)),
      ]),
    );
    const leafCert = signCert({
      subjectSpki: leafSpki,
      issuerPrivateKey: root.privateKey,
      notBefore: validFrom,
      notAfter: validTo,
      extensions: [ext],
    });

    const rootHash = createHash("sha256").update(Buffer.from(rootCert, "base64")).digest("hex");
    const svc = new AttestationService(
      makeConfig({
        ATTESTATION_EXTRA_ROOT_SHA256: rootHash,
        ATTESTATION_MIN_LEVEL: "strongbox",
        ATTESTATION_REQUIRE_TRUSTED_ROOT: true,
      }),
    );

    const outcome = svc.verifyChain([leafCert, rootCert], leafJwk);
    expect(outcome.level).toBe("strongbox");
    expect(outcome.trustedRoot).toBe(true);
    expect(outcome.challengeMatched).toBe(true);
    expect(svc.meetsPolicy(outcome).ok).toBe(true);
  });

  it("rejects mismatched public key, wrong challenge, or tampered chain", () => {
    const root = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const leaf = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const rootCert = signCert({
      subjectSpki: root.publicKey.export({ type: "spki", format: "der" }),
      issuerPrivateKey: root.privateKey,
      notBefore: validFrom,
      notAfter: validTo,
    });
    const extBadChallenge = derTlv(
      0x30,
      Buffer.concat([
        derTlv(0x06, ATT_OID_BYTES),
        derTlv(0x04, buildKeyDescription(1, "wrong-challenge")),
      ]),
    );
    const leafCert = signCert({
      subjectSpki: leaf.publicKey.export({ type: "spki", format: "der" }),
      issuerPrivateKey: root.privateKey,
      notBefore: validFrom,
      notAfter: validTo,
      extensions: [extBadChallenge],
    });

    const svc = new AttestationService(makeConfig());
    const wrongKeyOutcome = svc.verifyChain(
      [leafCert, rootCert],
      other.publicKey.export({ format: "jwk" }) as Record<string, unknown>,
    );
    expect(wrongKeyOutcome.level).toBe("invalid");

    const badChallengeOutcome = svc.verifyChain(
      [leafCert, rootCert],
      leaf.publicKey.export({ format: "jwk" }) as Record<string, unknown>,
    );
    expect(badChallengeOutcome.level).toBe("invalid");
    expect(badChallengeOutcome.reason).toContain("challenge");
  });
});
