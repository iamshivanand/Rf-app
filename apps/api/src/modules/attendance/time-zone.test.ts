import { describe, expect, it } from "vitest";
import {
  isValidTimeZone,
  nextZonedOccurrence,
  zonedDateString,
  zonedTimeToUtc,
} from "./time-zone.js";

describe("time zones", () => {
  it("converts a fixed-offset local time to UTC", () => {
    // Asia/Kolkata is UTC+05:30, with no DST.
    expect(zonedTimeToUtc("2026-03-10", "18:30", "Asia/Kolkata").toISOString()).toBe(
      "2026-03-10T13:00:00.000Z",
    );
    expect(zonedTimeToUtc("2026-03-10", "00:00", "Asia/Kolkata").toISOString()).toBe(
      "2026-03-09T18:30:00.000Z",
    );
  });

  it("handles UTC directly", () => {
    expect(zonedTimeToUtc("2026-03-10", "18:30", "UTC").toISOString()).toBe(
      "2026-03-10T18:30:00.000Z",
    );
  });

  it("uses the summer offset across US daylight saving", () => {
    // America/New_York: EST (UTC−5) in January, EDT (UTC−4) in July.
    expect(zonedTimeToUtc("2026-01-15", "18:30", "America/New_York").toISOString()).toBe(
      "2026-01-15T23:30:00.000Z",
    );
    expect(zonedTimeToUtc("2026-07-15", "18:30", "America/New_York").toISOString()).toBe(
      "2026-07-15T22:30:00.000Z",
    );
  });

  it("reports the local calendar date", () => {
    const instant = new Date("2026-03-10T20:00:00.000Z");
    expect(zonedDateString(instant, "Asia/Kolkata")).toBe("2026-03-11");
    expect(zonedDateString(instant, "UTC")).toBe("2026-03-10");
    expect(zonedDateString(instant, "America/Los_Angeles")).toBe("2026-03-10");
  });

  it("returns today's occurrence while it is still ahead", () => {
    const now = new Date("2026-03-10T12:00:00.000Z"); // 17:30 in Kolkata
    const next = nextZonedOccurrence(now, "18:30", "Asia/Kolkata");
    expect(next.date).toBe("2026-03-10");
    expect(next.instant.toISOString()).toBe("2026-03-10T13:00:00.000Z");
  });

  it("rolls to tomorrow once the time has passed", () => {
    const now = new Date("2026-03-10T13:00:01.000Z"); // just past 18:30 IST
    const next = nextZonedOccurrence(now, "18:30", "Asia/Kolkata");
    expect(next.date).toBe("2026-03-11");
    expect(next.instant.toISOString()).toBe("2026-03-11T13:00:00.000Z");
  });

  it("rejects unknown zones", () => {
    expect(isValidTimeZone("Asia/Kolkata")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
  });
});
