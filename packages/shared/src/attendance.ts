import { z } from "zod";
import { IsoDateTime, Sha256Hex, Uuid } from "./auth.js";

export const PunchType = z.enum(["IN", "OUT", "BREAK_START", "BREAK_END"]);
export type PunchType = z.infer<typeof PunchType>;

export const PunchRequest = z.object({
  type: PunchType,
  /** Client-generated idempotency key. Retries must reuse it. */
  clientEventId: Uuid,
  /** Device-observed time. Server time is authoritative; this is recorded for audit. */
  occurredAt: IsoDateTime,
});

export type PunchRequest = z.infer<typeof PunchRequest>;

export const PunchResponse = z.object({
  eventId: Uuid,
  /** Hash-chain digest of the appended event. */
  hash: Sha256Hex,
  recordedAt: IsoDateTime,
  /** true when the event was accepted from the offline outbox. */
  offlineVerified: z.boolean(),
  /** Derived status for the day after this event, when resolvable. */
  dailyStatus: z
    .enum(["present", "absent", "half_day", "on_leave", "holiday", "week_off", "in_progress"])
    .nullish(),
});

export type PunchResponse = z.infer<typeof PunchResponse>;

/**
 * Where an attendance event came from.
 *
 * `device` events carry the full AAL2 proof. `hr_manual` events are
 * administrative corrections made by HR from the portal: they are appended to
 * the same hash chain, carry the reason and the acting user, and are audited,
 * but they are not biometric assertions. `auto_punch_out` events are appended
 * by the server at the configured office-closing time for sessions that were
 * never closed by the employee.
 */
export const AttendanceSource = z.enum(["device", "hr_manual", "auto_punch_out", "regularisation"]);
export type AttendanceSource = z.infer<typeof AttendanceSource>;

export const ManualAttendanceRequest = z.object({
  employeeId: Uuid,
  /** A manual correction records a real IN or OUT punch. */
  type: z.enum(["IN", "OUT"]),
  occurredAt: IsoDateTime,
  /** Mandatory: why HR is changing attendance. Stored on the event and in the audit log. */
  reason: z.string().trim().min(5).max(500),
});

export type ManualAttendanceRequest = z.infer<typeof ManualAttendanceRequest>;

export const ManualAttendanceResponse = z.object({
  eventId: Uuid,
  hash: Sha256Hex,
  recordedAt: IsoDateTime,
  employeeId: Uuid,
  eventType: z.enum(["IN", "OUT"]),
  occurredAt: IsoDateTime,
  source: AttendanceSource,
  manualReason: z.string(),
});

export type ManualAttendanceResponse = z.infer<typeof ManualAttendanceResponse>;

export const AttendanceEventType = z.enum([
  "IN",
  "OUT",
  "BREAK_START",
  "BREAK_END",
  "REGULARISATION",
  "LEAVE_APPROVED",
]);

export type AttendanceEventType = z.infer<typeof AttendanceEventType>;

/**
 * The canonical, signable payload of an attendance event. The event hash is
 * computed over the canonical JSON of exactly these fields, chained to the
 * previous event's hash.
 */
export interface ChainableEvent {
  tenantId: string;
  employeeId: string;
  eventType: AttendanceEventType;
  occurredAt: string;
  clientEventId: string;
  payloadHash: string;
  /** Null for HR manual corrections, which have no step-up proof. */
  actionTokenJti: string | null;
  prevHash: string | null;
}
