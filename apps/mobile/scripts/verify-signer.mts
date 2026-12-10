/**
 * Verifies that the Expo app's software signer produces signatures the API
 * accepts. Run from apps/mobile:
 *
 *   node scripts/verify-signer.mts
 *
 * This mirrors src/lib/security/software.ts exactly: p256.sign with
 * prehash + compact encoding, public key exported as a JWK, verified with
 * node:crypto using ieee-p1363 (the same call @rfapp/crypto makes).
 */
import { createPublicKey, randomBytes, verify } from "node:crypto";
import { p256 } from "@noble/curves/nist.js";

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function jwkFromSecretKey(secretKey: Uint8Array): JsonWebKey {
  const publicKey = p256.getPublicKey(secretKey, false);
  return {
    kty: "EC",
    crv: "P-256",
    x: base64Url(publicKey.slice(1, 33)),
    y: base64Url(publicKey.slice(33, 65)),
    ext: true,
    key_ops: ["verify"],
  };
}

const payload = JSON.stringify({
  challengeId: "11111111-1111-4111-8111-111111111111",
  nonce: "nonce-value",
  payloadHash: "a".repeat(64),
  deviceId: "22222222-2222-4222-8222-222222222222",
  signedAt: new Date().toISOString(),
  livenessScore: 0.97,
  faceEmbeddingDigest: "b".repeat(64),
});

let failures = 0;

for (let index = 0; index < 50; index += 1) {
  const { secretKey } = p256.keygen(randomBytes(48));
  const signature = p256.sign(new TextEncoder().encode(payload), secretKey, {
    prehash: true,
    lowS: true,
    format: "compact",
  });

  if (signature.length !== 64) {
    console.error(`signature ${index}: expected 64 bytes, got ${signature.length}`);
    failures += 1;
    continue;
  }

  const key = createPublicKey({ key: jwkFromSecretKey(secretKey), format: "jwk" });
  const ok = verify(
    "sha256",
    Buffer.from(payload, "utf8"),
    { key, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature),
  );

  if (!ok) {
    console.error(`signature ${index}: node:crypto rejected the signature`);
    failures += 1;
  }
}

if (failures > 0) {
  console.error(`\n${failures} of 50 signatures failed`);
  process.exit(1);
}

console.log("SIGNER OK — 50/50 compact signatures verified with node:crypto (ieee-p1363)");
