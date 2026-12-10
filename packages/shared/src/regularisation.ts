import { z } from "zod";
import { Uuid } from "./auth.js";
import { IsoDate } from "./workforce.js";

/** Wall-clock HH:MM (24-hour). */
const Clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM");

export const RegularisationStatus = z.enum(["pending", "approved", "rejected", "cancelled"]);
export type RegularisationStatus = z.infer<typeof RegularisationStatus>;

export const RegularisationChannel = z.enum(["step_up", "portal"]);
export type RegularisationChannel = z.infer<typeof RegularisationChannel>;

/**
 * A missed-punch correction. Employees submit it for their own day; at least
 * one of `inTime`/`outTime` must be supplied. The date and times are local to
 * the tenant's time zone and converted to UTC when approved.
 */
export const RegularisationSubmitRequest = z
  .object({
    workDate: IsoDate,
    inTime: Clock.nullish(),
    outTime: Clock.nullish(),
    reason: z.string().trim().min(5).max(500),
    clientRequestId: Uuid,
  })
  .refine((value) => Boolean(value.inTime || value.outTime), {
    message: "supply an in time, an out time, or both",
    path: ["inTime"],
  });

export type RegularisationSubmitRequest = z.infer<typeof RegularisationSubmitRequest>;

export const RegularisationDecisionRequest = z.object({
  requestId: Uuid,
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export type RegularisationDecisionRequest = z.infer<typeof RegularisationDecisionRequest>;

export interface RegularisationView {
  id: string;
  employeeId: string;
  employeeCode?: string;
  employeeName?: string;
  workDate: string;
  inTime: string | null;
  outTime: string | null;
  reason: string;
  status: RegularisationStatus;
  channel: RegularisationChannel;
  appliedAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  canCancel: boolean;
  canDecide: boolean;
}
