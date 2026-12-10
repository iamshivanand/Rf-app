import { z } from "zod";
import { Uuid } from "./auth.js";

/**
 * Leave domain contract, shared by the API, the mobile app and the portal.
 *
 * Applying for leave is an AAL2 action on the phone (fingerprint + selfie +
 * location); its location policy is `record_only` because people apply from
 * home. The portal offers the same request at AAL1: no biometric evidence is
 * claimed, the channel is recorded, and the request still needs approval.
 */

export const LeaveType = z.enum([
  "casual",
  "sick",
  "earned",
  "comp_off",
  "unpaid",
  "maternity",
  "paternity",
]);

export type LeaveType = z.infer<typeof LeaveType>;

export const LeaveStatus = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected",
  CANCELLED: "cancelled",
} as const;

export type LeaveStatus = (typeof LeaveStatus)[keyof typeof LeaveStatus];

/**
 * Where a pending request sits in the approval chain.
 *
 * `manager` -> the reporting manager must decide first. `hr` -> the manager
 * tier is done (or the employee has no manager) and HR must decide. `done` ->
 * the request is approved, rejected or cancelled.
 */
export const LeaveApprovalStage = z.enum(["manager", "hr", "done"]);

export type LeaveApprovalStage = z.infer<typeof LeaveApprovalStage>;

/**
 * How a leave request was created.
 *
 * `step_up` carries AAL2 evidence (payload hash, action token, location,
 * face/liveness scores). `portal` is an AAL1 browser request: those evidence
 * fields are deliberately null, and the database check constraint enforces it.
 */
export const LeaveApplyChannel = z.enum(["step_up", "portal"]);

export type LeaveApplyChannel = z.infer<typeof LeaveApplyChannel>;

const DateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
  }, "expected a real calendar date");

export const LeaveApplyRequest = z
  .object({
    type: LeaveType,
    fromDate: DateOnly,
    toDate: DateOnly,
    halfDay: z.boolean().default(false),
    reason: z.string().trim().min(3).max(1000),
    /** Idempotency key. Retries after a lost response must reuse it. */
    clientRequestId: Uuid,
  })
  .refine((value) => value.toDate >= value.fromDate, {
    message: "toDate must be on or after fromDate",
    path: ["toDate"],
  })
  .refine((value) => !value.halfDay || value.fromDate === value.toDate, {
    message: "a half day must start and end on the same date",
    path: ["toDate"],
  });

export type LeaveApplyRequest = z.infer<typeof LeaveApplyRequest>;

/**
 * Cancelling names the request in the BODY, not the path.
 *
 * The action token is bound to `sha256(canonicalJson(body))`. If the target id
 * lived in the URL it would not be covered by that hash, so a token minted to
 * cancel one request could be replayed against another. Keeping it in the body
 * makes the authorisation inseparable from the target.
 */
export const LeaveCancelRequest = z.object({
  requestId: Uuid,
  reason: z.string().trim().max(500).optional(),
});

export type LeaveCancelRequest = z.infer<typeof LeaveCancelRequest>;

export const LeaveDecisionRequest = z.object({
  requestId: Uuid,
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export type LeaveDecisionRequest = z.infer<typeof LeaveDecisionRequest>;

/**
 * Inclusive day count between two calendar dates, in days.
 * Kept here so the device preview and the server ledger cannot disagree.
 */
export function leaveDayCount(fromDate: string, toDate: string, halfDay = false): number {
  if (halfDay) return 0.5;
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return Math.round((to - from) / 86_400_000) + 1;
}

export interface WorkingDayContext {
  /** 0 = Sunday … 6 = Saturday. Defaults to Saturday + Sunday. */
  weeklyOffDays?: readonly number[];
  /** Local calendar dates (YYYY-MM-DD) that are holidays. */
  holidays?: ReadonlySet<string>;
}

function utcDay(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export function isWorkingDay(date: string, context: WorkingDayContext = {}): boolean {
  const weeklyOff = context.weeklyOffDays ?? [0, 6];
  const parsed = utcDay(date);
  if (Number.isNaN(parsed.getTime())) return false;
  if (weeklyOff.includes(parsed.getUTCDay())) return false;
  return !(context.holidays?.has(date) ?? false);
}

/**
 * Chargeable leave days between two dates, excluding weekly offs and holidays.
 *
 * This is the ledger rule: a Friday-to-Monday request costs two days, not four.
 * A half day costs 0.5 only when the chosen date is itself a working day.
 */
export function countWorkingDays(
  fromDate: string,
  toDate: string,
  context: WorkingDayContext = {},
  halfDay = false,
): number {
  if (halfDay) return isWorkingDay(fromDate, context) ? 0.5 : 0;
  const from = utcDay(fromDate);
  const to = utcDay(toDate);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) return 0;

  let days = 0;
  for (let cursor = from.getTime(); cursor <= to.getTime(); cursor += 86_400_000) {
    if (isWorkingDay(new Date(cursor).toISOString().slice(0, 10), context)) days += 1;
  }
  return days;
}

export interface LeaveTypeView {
  id: string;
  code: LeaveType;
  name: string;
  annualQuotaDays: number;
  requiresApproval: boolean;
  /** 'none' books the annual quota up front; 'monthly'/'annual' accrue. */
  accrualFrequency: "none" | "monthly" | "annual";
  accrualDays: number;
  carryForwardCap: number;
  encashable: boolean;
}

export const LeaveEncashRequest = z.object({
  type: LeaveType,
  days: z.number().min(0.5).max(90),
  note: z.string().trim().max(500).optional(),
});

export type LeaveEncashRequest = z.infer<typeof LeaveEncashRequest>;

export interface LeaveEncashmentView {
  id: string;
  employeeId: string;
  typeCode: LeaveType;
  typeName: string;
  year: number;
  days: number;
  note: string | null;
  createdAt: string;
}

export interface LeaveBalanceView {
  leaveTypeId: string;
  code: LeaveType;
  name: string;
  year: number;
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  availableDays: number;
}

export interface LeaveRequestView {
  id: string;
  typeCode: LeaveType;
  typeName: string;
  employeeCode?: string;
  employeeName?: string;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  days: number;
  reason: string;
  status: LeaveStatus;
  /** `step_up` = AAL2 from the app, `portal` = AAL1 from the browser. */
  channel: LeaveApplyChannel;
  /** Manager -> HR chain position. */
  approvalStage: LeaveApprovalStage;
  appliedAt: string;
  managerDecidedAt: string | null;
  managerNote: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** True when the caller may still cancel this request. */
  canCancel: boolean;
  /** True when the caller is allowed to decide this request at its current stage. */
  canDecide: boolean;
}
