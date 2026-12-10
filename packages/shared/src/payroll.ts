import { z } from "zod";

/**
 * Payroll domain contract.
 *
 * A payroll period is a calendar month. While it is `open` the preview is
 * computed live from the attendance chain and approved leave. Locking it
 * snapshots one row per employee into `payroll_entries`, so a later punch
 * correction or leave decision cannot silently change a month that has already
 * been paid. Locking is audited and needs a written reason.
 */

export const PayrollPeriodStatus = {
  OPEN: "open",
  LOCKED: "locked",
} as const;

export type PayrollPeriodStatus = (typeof PayrollPeriodStatus)[keyof typeof PayrollPeriodStatus];

const Month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "expected YYYY-MM")
  .refine((value) => {
    const [yearText, monthText] = value.split("-");
    const year = Number(yearText);
    const month = Number(monthText);
    return year >= 2000 && year <= 2100 && month >= 1 && month <= 12;
  }, "expected a real calendar month");

export const CreatePayrollPeriodRequest = z.object({
  /** Calendar month in the tenant's payroll timezone (UTC). */
  month: Month,
});

export type CreatePayrollPeriodRequest = z.infer<typeof CreatePayrollPeriodRequest>;

export const LockPayrollPeriodRequest = z.object({
  /** Why the month is being locked; kept on the audit entry. */
  reason: z.string().trim().min(5).max(500),
});

export type LockPayrollPeriodRequest = z.infer<typeof LockPayrollPeriodRequest>;

/** One employee's computed month. Day values may be fractional (half-day leave). */
export interface PayrollEntryView {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  /** Distinct UTC dates with an IN punch (device or HR correction). */
  daysPresent: number;
  /** Approved leave days falling inside the period. */
  daysLeave: number;
  /** Leave days that also have a punch; counted once in payable. */
  overlapDays: number;
  /** daysPresent + daysLeave - overlapDays. */
  payableDays: number;
  /** Working days (per weekly offs + holidays) not covered by punches or approved leave. */
  lopDays: number;
  /** Overtime minutes under the tenant's daily/weekly OT formula. */
  overtimeMinutes: number;
  /** Distinct dates whose IN came from a manual correction. */
  daysManual: number;
  /** Every hr_manual event (IN and OUT) in the period. */
  manualCorrections: number;
  eventCount: number;
  firstIn: string | null;
  lastOut: string | null;
}

export interface PayrollPeriodView {
  id: string;
  /** YYYY-MM */
  month: string;
  periodStart: string;
  periodEnd: string;
  status: PayrollPeriodStatus;
  lockedAt: string | null;
  lockedByName: string | null;
  employeeCount: number;
  payableDays: number;
  manualCorrections: number;
}

export interface PayrollPreviewView {
  period: PayrollPeriodView;
  entries: PayrollEntryView[];
  totals: {
    employees: number;
    daysPresent: number;
    daysLeave: number;
    payableDays: number;
    manualCorrections: number;
  };
  /** True when the figures are the locked snapshot, not a live computation. */
  locked: boolean;
  generatedAt: string;
}

export interface PayrollExportResponse {
  filename: string;
  contentType: "text/csv; charset=utf-8";
  /** RFC 4180 CSV, one row per employee. */
  csv: string;
}
