import { generateKeyPairSync } from "node:crypto";
import type { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlayIntegrityService } from "./play-integrity.service.js";

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService {
  return {
    get: <T>(key: string) => overrides[key] as T,
  } as unknown as ConfigService;
}

describe("PlayIntegrityService", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports unconfigured when credentials are absent", async () => {
    const svc = new PlayIntegrityService(makeConfig());
    expect(svc.isConfigured()).toBe(false);
    const outcome = await svc.verifyToken("some-token");
    expect(outcome.configured).toBe(false);
    expect(outcome.verified).toBe(false);
  });

  it("verifies PLAY_RECOGNIZED + MEETS_DEVICE_INTEGRITY verdicts", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: "goog-oauth-tok", expires_in: 3600 }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            tokenPayloadExternal: {
              appIntegrity: { appRecognitionVerdict: "PLAY_RECOGNIZED" },
              deviceIntegrity: { deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"] },
            },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const svc = new PlayIntegrityService(
      makeConfig({
        PLAY_INTEGRITY_PACKAGE_NAME: "com.rfapp.mobile",
        PLAY_INTEGRITY_SERVICE_ACCOUNT_EMAIL: "integrity@demo.iam.gserviceaccount.com",
        PLAY_INTEGRITY_PRIVATE_KEY: pem,
      }),
    );

    const outcome = await svc.verifyToken("valid-integrity-token");
    expect(outcome.configured).toBe(true);
    expect(outcome.verified).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
