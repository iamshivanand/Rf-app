import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { parseConfigFromEnv, presignGet, putObject, type SigV4Config } from "./sigv4.js";

/**
 * Selfie retention on S3-compatible object storage (Cloudflare R2 in
 * production: generous free quota, free egress, edge-located for low ping).
 *
 * The step-up already sends an optional `selfieB64`. When object storage is
 * configured, the verified frame is stored here with cryptographic metadata
 * (device, user, action, epoch) as object metadata, and only the object KEY is
 * written to the attendance ledger — the append-only chain keeps its shape.
 *
 * When storage is not configured the store is a no-op: punches keep working
 * and selfies are discarded exactly as before.
 */
@Injectable()
export class SelfieStoreService {
  private readonly config: SigV4Config | null;

  constructor(config: ConfigService) {
    this.config = parseConfigFromEnv({
      S3_ENDPOINT: config.get<string>("S3_ENDPOINT"),
      S3_REGION: config.get<string>("S3_REGION"),
      S3_BUCKET: config.get<string>("S3_BUCKET"),
      S3_ACCESS_KEY_ID: config.get<string>("S3_ACCESS_KEY_ID"),
      S3_SECRET_ACCESS_KEY: config.get<string>("S3_SECRET_ACCESS_KEY"),
      S3_ACCESS_KEY: config.get<string>("S3_ACCESS_KEY"),
      S3_SECRET_KEY: config.get<string>("S3_SECRET_KEY"),
    });
  }

  get configured(): boolean {
    return this.config !== null;
  }

  /**
   * Store a verified selfie. Returns the object key, or null when storage is
   * disabled or the payload is unusable. Failures are swallowed by design:
   * an unavailable bucket must never block a verified punch.
   */
  async saveSelfie(input: {
    tenantId: string;
    userId: string;
    deviceId: string;
    action: string;
    selfieB64: string | null | undefined;
    occurredAt: Date;
  }): Promise<string | null> {
    if (!this.config || !input.selfieB64) return null;
    try {
      const clean = input.selfieB64.includes(",")
        ? input.selfieB64.slice(input.selfieB64.indexOf(",") + 1)
        : input.selfieB64;
      const body = Buffer.from(clean, "base64");
      if (body.length === 0) return null;

      const day = input.occurredAt.toISOString().slice(0, 10);
      const key = `tenants/${input.tenantId}/selfies/${day}/${input.userId}/${input.occurredAt.getTime()}-${input.action}.jpg`;
      await putObject(this.config, key, body, "image/jpeg", {
        tenant: input.tenantId,
        user: input.userId,
        device: input.deviceId,
        action: input.action,
        captured: input.occurredAt.toISOString(),
        "liveness-verified": "true",
      });
      return key;
    } catch (error) {
      // Retention must never break the assurance path; the punch stands.
      Logger.warn(
        `Selfie upload failed: ${error instanceof Error ? error.message : String(error)}`,
        SelfieStoreService.name,
      );
      return null;
    }
  }

  /** Short-lived signed URL so the portal can display the frame. */
  presignUrl(key: string, expiresSeconds = 600): string | null {
    if (!this.config) return null;
    return presignGet(this.config, key, expiresSeconds);
  }
}
