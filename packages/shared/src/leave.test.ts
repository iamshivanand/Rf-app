import { describe, expect, it } from "vitest";
import { LeaveApplyRequest, leaveDayCount } from "./leave.js";

const base = {
  type: "casual" as const,
  fromDate: "2026-11-30",
  toDate: "2026-12-02",
  halfDay: false,
  reason: "Family event",
  clientRequestId: "11111111-1111-4111-8111-111111111111",
};

describe("leaveDayCount", () => {
  it("counts both endpoints", () => {
    expect(leaveDayCount("2026-11-30", "2026-11-30")).toBe(1);
    expect(leaveDayCount("2026-11-30", "2026-12-02")).toBe(3);
  });

  it("spans month and year boundaries", () => {
    expect(leaveDayCount("2026-12-31", "2027-01-01")).toBe(2);
    expect(leaveDayCount("2028-02-28", "2028-03-01")).toBe(3); // leap year
  });

  it("treats a half day as 0.5", () => {
    expect(leaveDayCount("2026-11-30", "2026-11-30", true)).toBe(0.5);
  });

  it("returns 0 for an inverted range", () => {
    expect(leaveDayCount("2026-12-02", "2026-11-30")).toBe(0);
  });
});

describe("LeaveApplyRequest", () => {
  it("accepts a valid range", () => {
    expect(LeaveApplyRequest.safeParse(base).success).toBe(true);
  });

  it("rejects an inverted range", () => {
    const result = LeaveApplyRequest.safeParse({ ...base, toDate: "2026-11-29" });
    expect(result.success).toBe(false);
  });

  it("rejects a multi-day half day", () => {
    const result = LeaveApplyRequest.safeParse({ ...base, halfDay: true });
    expect(result.success).toBe(false);
  });

  it("rejects an impossible calendar date", () => {
    const result = LeaveApplyRequest.safeParse({
      ...base,
      fromDate: "2026-02-30",
      toDate: "2026-02-30",
    });
    expect(result.success).toBe(false);
  });

  it("requires a clientRequestId for idempotency", () => {
    const { clientRequestId: _omit, ...without } = base;
    expect(LeaveApplyRequest.safeParse(without).success).toBe(false);
  });
});
