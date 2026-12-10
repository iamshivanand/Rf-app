import { randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { digestsEqual, sha256Hex } from "@rfapp/crypto";
import type Redis from "ioredis";
import { REDIS } from "../../redis/redis.module.js";

export interface ChallengeRecord {
  userId: string;
  deviceId: string;
  action: string;
  payloadHash: string;
  nonceHash: string;
  expiresAt: string;
}

export interface IssuedChallenge {
  challengeId: string;
  nonce: string;
  expiresAt: Date;
}

/**
 * Server-side, single-use step-up challenges.
 *
 * The nonce is never stored in plaintext; only its digest. Consumption uses
 * GETDEL so a replayed challenge can never succeed twice.
 */
@Injectable()
export class ChallengeService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async create(
    input: Omit<ChallengeRecord, "nonceHash" | "expiresAt">,
    ttlSeconds: number,
  ): Promise<IssuedChallenge> {
    const challengeId = randomUUID();
    const nonce = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + ttlSeconds * 1_000);

    const record: ChallengeRecord = {
      ...input,
      nonceHash: sha256Hex(nonce),
      expiresAt: expiresAt.toISOString(),
    };

    await this.redis.set(
      `stepup:challenge:${challengeId}`,
      JSON.stringify(record),
      "EX",
      ttlSeconds,
    );

    return { challengeId, nonce, expiresAt };
  }

  async consume(challengeId: string): Promise<ChallengeRecord | null> {
    const raw = await this.redis.getdel(`stepup:challenge:${challengeId}`);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as ChallengeRecord;
    } catch {
      return null;
    }
  }

  verifyNonce(record: ChallengeRecord, nonce: string): boolean {
    return digestsEqual(record.nonceHash, sha256Hex(nonce));
  }
}
