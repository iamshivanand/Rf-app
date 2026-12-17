import assert from "node:assert/strict";
import { classifyAppError } from "../src/lib/error-copy.ts";

function fakeApiError(
  message: string,
  status: number,
  code?: string,
  meta?: Record<string, unknown>,
) {
  const err = new Error(message) as Error & {
    status: number;
    code?: string;
    meta?: Record<string, unknown>;
  };
  err.status = status;
  err.code = code;
  err.meta = meta;
  return err;
}

const outside = classifyAppError(
  fakeApiError(
    "punch rejected: you are outside the premises of HQ (~185 m away, allowed within 30 m)",
    403,
    "OUTSIDE_GEOFENCE",
    { siteName: "HQ", distanceMeters: 185, radiusMeters: 30, accuracyMeters: 12 },
  ),
);
assert.equal(outside.presentation, "critical");
assert.equal(outside.tone, "danger");
assert.equal(outside.title, "Outside Office Premises");
assert.equal(outside.actionKind, "recheck_gps");
assert.ok(outside.message.includes("185 m"));
assert.ok(outside.details?.some((d) => d.label === "Office" && d.value === "HQ"));
assert.ok(outside.details?.some((d) => d.label === "Your distance" && d.value === "~185 m away"));

const weakGps = classifyAppError(
  fakeApiError(
    "location accuracy is too coarse for geofence verification",
    403,
    "LOCATION_ACCURACY_TOO_LOW",
    {
      accuracyMeters: 92,
      maxAccuracyMeters: 50,
    },
  ),
);
assert.equal(weakGps.presentation, "critical");
assert.equal(weakGps.tone, "warn");
assert.equal(weakGps.title, "GPS Signal Too Weak");
assert.ok(weakGps.details?.some((d) => d.value === "±92 m"));

const mockGps = classifyAppError(fakeApiError("mock location detected", 403, "MOCK_LOCATION"));
assert.equal(mockGps.presentation, "critical");
assert.equal(mockGps.title, "Mock Location Blocked");

const faceFail = classifyAppError(fakeApiError("face does not match", 403, "FACE_MISMATCH"));
assert.equal(faceFail.presentation, "critical");
assert.equal(faceFail.title, "Face Verification Failed");
assert.equal(faceFail.actionKind, "retry");

const netErr = classifyAppError(
  fakeApiError("Cannot reach the server at http://192.168.1.2:4100/api.", 0),
);
assert.equal(netErr.presentation, "toast");
assert.equal(netErr.title, "Could Not Reach Server");
assert.equal(netErr.actionKind, "retry");

const locErr = new Error("Turn on location services to continue.");
locErr.name = "LocationUnavailableError";
const locClassified = classifyAppError(locErr);
assert.equal(locClassified.presentation, "critical");
assert.equal(locClassified.actionKind, "recheck_gps");

console.log("verify-error-copy: all 6 assertions passed");
