import { Inject, Injectable } from "@nestjs/common";
import type { LocationProof } from "@rfapp/shared";
import { eq } from "drizzle-orm";
import type Redis from "ioredis";
import { type Database, DB } from "../../db/db.module.js";
import { actionTokens } from "../../db/schema.js";
import { REDIS } from "../../redis/redis.module.js";

/**
 * The verified outcome of a step-up, keyed by the action token's jti.
 *
 * Keeping this server-side means the punch handler never trusts location or
 * biometric scores supplied in the request body: it reads what the server
 * itself verified seconds earlier, then burns it.
 */
export interface StepUpProof {
  tenantId: string;
  userId: string;
  deviceId: string;
  action: string;
  faceScore: number;
  livenessScore: number;
  location: LocationProof;
  inGeofence: boolean;
  siteId: string | null;
  /** Object-storage key of the retained selfie (null when retention is off). */
  selfieKey: string | null;
}

@Injectable()
export class ProofStore {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(DB) private readonly db: Database,
  ) {}

  async save(jti: string, proof: StepUpProof, ttlSeconds: number): Promise<void> {
    await this.redis.set(`stepup:proof:${jti}`, JSON.stringify(proof), "EX", ttlSeconds);
  }

  /** Single-use: the proof is removed as soon as it is read. */
  async take(jti: string): Promise<StepUpProof | null> {
    const raw = await this.redis.getdel(`stepup:proof:${jti}`);
    if (!raw) return null;
    await this.db.update(actionTokens).set({ usedAt: new Date() }).where(eq(actionTokens.jti, jti));
    try {
      return JSON.parse(raw) as StepUpProof;
    } catch {
      return null;
    }
  }
}
