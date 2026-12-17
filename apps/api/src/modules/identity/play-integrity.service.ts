import { Injectable, Logger } from "@nestjs/common";
// Value import for Nest DI (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";
import { importPKCS8, SignJWT } from "jose";

export interface PlayIntegrityOutcome {
  configured: boolean;
  verified: boolean;
  verdict: Record<string, unknown> | null;
  reason?: string;
}

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
}

@Injectable()
export class PlayIntegrityService {
  private readonly logger = new Logger(PlayIntegrityService.name);
  private cachedToken: CachedAccessToken | null = null;

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>("PLAY_INTEGRITY_PACKAGE_NAME") &&
        this.config.get<string>("PLAY_INTEGRITY_SERVICE_ACCOUNT_EMAIL") &&
        this.config.get<string>("PLAY_INTEGRITY_PRIVATE_KEY"),
    );
  }

  isEnforced(): boolean {
    return this.config.get<boolean>("PLAY_INTEGRITY_ENFORCE") ?? false;
  }

  async verifyToken(integrityToken: string | null | undefined): Promise<PlayIntegrityOutcome> {
    if (!this.isConfigured()) {
      return {
        configured: false,
        verified: false,
        verdict: null,
        reason: "Play Integrity credentials not configured",
      };
    }

    if (!integrityToken) {
      return {
        configured: true,
        verified: false,
        verdict: null,
        reason: "missing Play Integrity token",
      };
    }

    try {
      const accessToken = await this.getGoogleAccessToken();
      const packageName = this.config.get<string>("PLAY_INTEGRITY_PACKAGE_NAME")!;
      const response = await fetch(
        `https://playintegrity.googleapis.com/v1/${encodeURIComponent(packageName)}:decodeIntegrityToken`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ integrity_token: integrityToken }),
          signal: AbortSignal.timeout(8_000),
        },
      );

      if (!response.ok) {
        return {
          configured: true,
          verified: false,
          verdict: null,
          reason: `Play Integrity API returned HTTP ${response.status}`,
        };
      }

      const body = (await response.json()) as {
        tokenPayloadExternal?: {
          appIntegrity?: { appRecognitionVerdict?: string };
          deviceIntegrity?: { deviceRecognitionVerdict?: string[] };
        };
      };
      const payload = body.tokenPayloadExternal ?? {};
      const appOk = payload.appIntegrity?.appRecognitionVerdict === "PLAY_RECOGNIZED";
      const deviceVerdicts = payload.deviceIntegrity?.deviceRecognitionVerdict ?? [];
      const deviceOk =
        deviceVerdicts.includes("MEETS_DEVICE_INTEGRITY") ||
        deviceVerdicts.includes("MEETS_STRONG_INTEGRITY");

      if (!appOk || !deviceOk) {
        return {
          configured: true,
          verified: false,
          verdict: payload as Record<string, unknown>,
          reason: `integrity verdict rejected (app=${payload.appIntegrity?.appRecognitionVerdict ?? "none"}, device=${deviceVerdicts.join(",") || "none"})`,
        };
      }

      return {
        configured: true,
        verified: true,
        verdict: payload as Record<string, unknown>,
      };
    } catch (error) {
      this.logger.warn(`Play Integrity verification failed: ${String(error)}`);
      return {
        configured: true,
        verified: false,
        verdict: null,
        reason: "Play Integrity verification request failed",
      };
    }
  }

  private async getGoogleAccessToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAtMs - Date.now() > 60_000) {
      return this.cachedToken.token;
    }

    const email = this.config.get<string>("PLAY_INTEGRITY_SERVICE_ACCOUNT_EMAIL")!;
    const rawKey = this.config.get<string>("PLAY_INTEGRITY_PRIVATE_KEY")!.replace(/\\n/g, "\n");
    const privateKey = await importPKCS8(rawKey, "RS256");

    const assertion = await new SignJWT({
      scope: "https://www.googleapis.com/auth/playintegrity",
    })
      .setProtectedHeader({ alg: "RS256", typ: "JWT" })
      .setIssuer(email)
      .setSubject(email)
      .setAudience("https://oauth2.googleapis.com/token")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }),
      signal: AbortSignal.timeout(8_000),
    });

    if (!tokenRes.ok) {
      throw new Error(`Google OAuth2 returned HTTP ${tokenRes.status}`);
    }
    const data = (await tokenRes.json()) as { access_token: string; expires_in?: number };
    this.cachedToken = {
      token: data.access_token,
      expiresAtMs: Date.now() + (data.expires_in ?? 3600) * 1000,
    };
    return data.access_token;
  }
}
