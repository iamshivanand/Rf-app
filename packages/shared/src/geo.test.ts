import { describe, expect, it } from "vitest";
import { haversineMeters } from "./geo.js";

describe("haversineMeters", () => {
  it("returns 0 for identical coordinates", () => {
    expect(haversineMeters(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
  });

  it("computes ~111.19 km per degree of latitude", () => {
    const meters = haversineMeters(0, 0, 1, 0);
    expect(meters).toBeGreaterThan(111_000);
    expect(meters).toBeLessThan(111_400);
  });

  it("measures small office-scale offsets accurately", () => {
    // ~0.0018 deg latitude is ~200 m
    const meters = haversineMeters(12.9716, 77.5946, 12.9734, 77.5946);
    expect(meters).toBeGreaterThan(190);
    expect(meters).toBeLessThan(210);
  });
});
