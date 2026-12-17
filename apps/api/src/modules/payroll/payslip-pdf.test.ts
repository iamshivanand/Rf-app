import { describe, expect, it } from "vitest";
import { generatePayslipPdf } from "./payslip-pdf.js";

describe("payslip-pdf", () => {
  it("generates a valid PDF 1.4 buffer with earnings, deductions, and net pay", () => {
    const pdf = generatePayslipPdf({
      tenantName: "Demo Org",
      month: "2026-12",
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      employeeCode: "EMP003",
      employeeName: "Demo Employee",
      department: "Engineering",
      pan: "ABCDE1234F",
      uan: "100123456789",
      bankName: "HDFC Bank",
      bankAccountNumber: "50100012345678",
      bankIfsc: "HDFC0000123",
      daysPresent: 20,
      daysLeave: 2,
      payableDays: 22,
      lopDays: 0,
      overtimeMinutes: 60,
      basicEarned: 30_000,
      hraEarned: 15_000,
      allowancesEarned: 5_000,
      overtimePay: 500,
      grossEarnings: 50_000,
      lopDeduction: 0,
      pfEmployee: 1_800,
      pfEmployer: 1_800,
      esiEmployee: 0,
      esiEmployer: 0,
      professionalTax: 200,
      tds: 0,
      totalDeductions: 2_000,
      netPay: 48_500,
      lockedAt: "2026-12-31T18:00:00.000Z",
    });

    const text = pdf.toString("utf8");
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("Demo Employee \\(EMP003\\)");
    expect(text).toContain("NET PAYABLE: INR 48,500.00");
    expect(text).toContain("XXXX5678");
  });
});
