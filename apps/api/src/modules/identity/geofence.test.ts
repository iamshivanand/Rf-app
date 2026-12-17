import { describe, expect, it, vi } from "vitest";
import { GeofenceService } from "./geofence.js";

describe("GeofenceService", () => {
  it("rejects arbitrary beaconId when BSSID is required and does not match", async () => {
    const fakeDb = {
      execute: vi.fn().mockResolvedValue([
        {
          id: "11111111-1111-4111-8111-111111111111",
          radius_meters: 25,
          bssids: ["aa:bb:cc:dd:ee:ff"],
          has_polygon: false,
        },
      ]),
    };

    const service = new GeofenceService(fakeDb as never);
    const res = await service.evaluate("22222222-2222-4222-8222-222222222222", {
      lat: 12.9716,
      lng: 77.5946,
      accuracyMeters: 10,
      bssid: null,
      beaconId: "spoofed-beacon",
      isMocked: false,
      capturedAt: new Date().toISOString(),
    });

    expect(res.inGeofence).toBe(true);
    expect(res.bssidRequired).toBe(true);
    expect(res.bssidMatched).toBe(false);
    expect(res.accepted).toBe(false);
  });

  it("returns distance diagnostics when an assigned site check fails", async () => {
    const fakeDb = {
      execute: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ name: "HQ", radius_meters: 30, distance_meters: 185 }]),
    };

    const service = new GeofenceService(fakeDb as never);
    const res = await service.evaluate(
      "22222222-2222-4222-8222-222222222222",
      {
        lat: 12.9734,
        lng: 77.5946,
        accuracyMeters: 12,
        bssid: null,
        beaconId: null,
        isMocked: false,
        capturedAt: new Date().toISOString(),
      },
      "11111111-1111-4111-8111-111111111111",
    );

    expect(res.inGeofence).toBe(false);
    expect(res.accepted).toBe(false);
    expect(res.siteName).toBe("HQ");
    expect(res.radiusMeters).toBe(30);
    expect(res.distanceMeters).toBe(185);
  });
});
