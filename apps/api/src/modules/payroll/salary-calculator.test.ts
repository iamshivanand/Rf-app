import { describe, expect, it } from "vitest";
import { computeEmployeePayrollMoney, estimateMonthlyNewRegimeTds } from "./salary-calculator.js";

describe("salary-calculator", () => {
  it("returns zeros when no salary structure is configured", () => {
    const out = computeEmployeePayrollMoney(null, {
      calendarDays: 30,
      workingDays: 22,
      payableDays: 22,
      lopDays: 0,
      overtimeMinutes: 120,
    });
    expect(out.hasSalaryStructure).toBe(false);
    expect(out.netPay).toBe(0);
  });

  it("computes PF (capped at 15k), PT, zero ESI above 21k, and OT pay", () => {
    const out = computeEmployeePayrollMoney(
      {
        basicMonthly: 30_000,
        hraMonthly: 15_000,
        specialAllowanceMonthly: 5_000,
        otherAllowanceMonthly: 0,
        pfApplicable: true,
        pfWageCap: true,
        esiApplicable: true,
        ptApplicable: true,
        tdsMonthlyOverride: null,
        overtimeHourlyRate: 400,
      },
      {
        calendarDays: 30,
        workingDays: 22,
        payableDays: 22,
        lopDays: 0,
        overtimeMinutes: 90,
      },
    );
    expect(out.grossEarnings).toBe(50_000);
    expect(out.overtimePay).toBe(600);
    expect(out.pfEmployee).toBe(1800);
    expect(out.esiEmployee).toBe(0);
    expect(out.professionalTax).toBe(200);
    expect(out.tds).toBe(0);
    expect(out.netPay).toBe(48_600);
  });

  it("computes ESI and pro-rata LOP deduction for <= 21k gross", () => {
    const out = computeEmployeePayrollMoney(
      {
        basicMonthly: 12_000,
        hraMonthly: 4_000,
        specialAllowanceMonthly: 2_000,
        otherAllowanceMonthly: 0,
        pfApplicable: true,
        pfWageCap: true,
        esiApplicable: true,
        ptApplicable: true,
        tdsMonthlyOverride: null,
        overtimeHourlyRate: null,
      },
      {
        calendarDays: 30,
        workingDays: 20,
        payableDays: 18,
        lopDays: 2,
        overtimeMinutes: 0,
      },
    );
    expect(out.grossEarnings).toBe(16_200);
    expect(out.lopDeduction).toBe(1_800);
    expect(out.pfEmployee).toBe(1296); // 12% of 10,800
    expect(out.esiEmployee).toBe(122); // ceil(16200 * 0.0075) = 122
    expect(out.professionalTax).toBe(200);
  });

  it("estimates FY25-26 New Regime TDS only above 12.75L annual gross", () => {
    expect(estimateMonthlyNewRegimeTds(100_000)).toBe(0);
    expect(estimateMonthlyNewRegimeTds(150_000)).toBeGreaterThan(10_000);
  });
});
