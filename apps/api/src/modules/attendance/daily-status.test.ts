import { describe, expect, it } from "vitest";
import { computeDailyStatus, type ShiftRule } from "./daily-status.js";

const shift: ShiftRule = {
  name: "General",
  segments: [{ start: "09:00", end: "18:00" }],
  graceMinutes: 10,
  earlyExitGraceMinutes: 10,
  halfDayMinutes: 240,
  fullDayMinutes: 480,
  overtimeAfterMinutes: 510,
};

describe("computeDailyStatus", () => {
  const now = new Date("2026-12-17T12:00:00.000Z");

  it("marks full day present when workedMinutes >= fullDayMinutes", () => {
    const res = computeDailyStatus({
      date: "2026-12-16",
      timeZone: "UTC",
      weeklyOffDays: [0, 6],
      shift,
      holidayName: null,
      leaveDays: 0,
      events: [
        { type: "IN", occurredAt: new Date("2026-12-16T09:00:00.000Z") },
        { type: "OUT", occurredAt: new Date("2026-12-16T18:00:00.000Z") },
      ],
      now,
    });
    expect(res.status).toBe("present");
    expect(res.workedMinutes).toBe(540);
    expect(res.overtimeMinutes).toBe(30);
    expect(res.missingOut).toBe(false);
  });

  it("marks half_day when workedMinutes >= halfDayMinutes and < fullDayMinutes", () => {
    const res = computeDailyStatus({
      date: "2026-12-16",
      timeZone: "UTC",
      weeklyOffDays: [0, 6],
      shift,
      holidayName: null,
      leaveDays: 0,
      events: [
        { type: "IN", occurredAt: new Date("2026-12-16T09:00:00.000Z") },
        { type: "OUT", occurredAt: new Date("2026-12-16T14:00:00.000Z") },
      ],
      now,
    });
    expect(res.status).toBe("half_day");
    expect(res.workedMinutes).toBe(300);
  });

  it("does not credit phantom hours or mark present on past day with missing OUT", () => {
    const res = computeDailyStatus({
      date: "2026-12-16",
      timeZone: "UTC",
      weeklyOffDays: [0, 6],
      shift,
      holidayName: null,
      leaveDays: 0,
      events: [{ type: "IN", occurredAt: new Date("2026-12-16T09:00:00.000Z") }],
      now,
    });
    expect(res.status).toBe("half_day");
    expect(res.missingOut).toBe(true);
    expect(res.workedMinutes).toBe(0);
  });
});
