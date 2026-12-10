import { z } from "zod";
import { Uuid } from "./auth.js";
import { IsoDate } from "./workforce.js";

/**
 * Shift swap between two employees: the requester gives their shift on
 * `requesterDate` to the target and, when `targetDate` is set, takes the
 * target's shift that day. The target must accept first, then HR approves;
 * approval writes per-day shift overrides so rosters and payroll both see it.
 */
export const ShiftSwapSubmitRequest = z
  .object({
    targetEmployeeId: Uuid,
    requesterDate: IsoDate,
    targetDate: IsoDate.nullish(),
    reason: z.string().trim().min(5).max(500),
    clientRequestId: Uuid,
  })
  .refine((value) => !value.targetDate || value.targetDate !== value.requesterDate, {
    message: "the two dates must differ",
    path: ["targetDate"],
  });

export type ShiftSwapSubmitRequest = z.infer<typeof ShiftSwapSubmitRequest>;

export const ShiftSwapTargetDecisionRequest = z.object({
  requestId: Uuid,
  decision: z.enum(["accept", "decline"]),
  note: z.string().trim().max(500).optional(),
});

export type ShiftSwapTargetDecisionRequest = z.infer<typeof ShiftSwapTargetDecisionRequest>;

export const ShiftSwapDecisionRequest = z.object({
  requestId: Uuid,
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export type ShiftSwapDecisionRequest = z.infer<typeof ShiftSwapDecisionRequest>;

export interface ShiftSwapView {
  id: string;
  requesterId: string;
  requesterName?: string;
  requesterCode?: string;
  targetId: string;
  targetName?: string;
  targetCode?: string;
  requesterDate: string;
  targetDate: string | null;
  reason: string;
  targetDecision: "pending" | "accepted" | "declined";
  status: "pending" | "approved" | "rejected" | "cancelled";
  channel: "step_up" | "portal";
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  /** What the signed-in user can still do with this swap. */
  canAcceptDecline: boolean;
  canDecide: boolean;
  canCancel: boolean;
}
