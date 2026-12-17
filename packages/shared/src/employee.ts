import { z } from "zod";
import { IsoDateTime, Uuid } from "./auth.js";

/**
 * HR-side onboarding.
 *
 * HR creates the record and nothing else: no password, no biometrics, no
 * device. Those three are produced on the employee's own phone, which is the
 * whole point of the model — HR must never be able to impersonate an employee.
 */
export const CreateEmployeeRequest = z.object({
  fullName: z.string().min(1).max(120),
  email: z.string().email(),
  employeeCode: z.string().min(1).max(32),
  /** Site decides which geofence applies to this employee's punches. */
  siteId: Uuid.nullish(),
  managerId: Uuid.nullish(),
  /** Defaults to ["employee"] when omitted. */
  roles: z.array(z.string().min(1).max(32)).min(1).max(8).optional(),
});

export type CreateEmployeeRequest = z.infer<typeof CreateEmployeeRequest>;

/**
 * HR-side edit of an existing employee. Fields left out stay unchanged;
 * `siteId` / `managerId` accept null to clear the assignment. The employee
 * code is deliberately immutable — payroll and the attendance chain key on it.
 */
export const UpdateEmployeeRequest = z.object({
  fullName: z.string().min(1).max(120).optional(),
  siteId: Uuid.nullish(),
  managerId: Uuid.nullish(),
  /** Replaces the whole role set when present. */
  roles: z.array(z.string().min(1).max(32)).min(1).max(8).optional(),
});

export type UpdateEmployeeRequest = z.infer<typeof UpdateEmployeeRequest>;

export const EmployeeView = z.object({
  id: Uuid,
  userId: Uuid,
  fullName: z.string(),
  employeeCode: z.string(),
  email: z.string(),
  /** "invited" until the employee sets their own password. */
  status: z.string(),
  siteId: Uuid.nullable(),
  siteName: z.string().nullable(),
  managerId: Uuid.nullable().optional(),
  managerName: z.string().nullable().optional(),
  roles: z.array(z.string()),
  faceEnrolled: z.boolean(),
  deviceCount: z.number().int(),
  createdAt: IsoDateTime,
});

export type EmployeeView = z.infer<typeof EmployeeView>;

export const CreateEmployeeResponse = z.object({
  employee: EmployeeView,
  /** Shown to HR once; only the hash is stored. */
  inviteCode: z.string(),
  inviteExpiresAt: IsoDateTime,
});

export type CreateEmployeeResponse = z.infer<typeof CreateEmployeeResponse>;

export const ActivateAccountRequest = z.object({
  email: z.string().email(),
  inviteCode: z.string().min(8).max(128),
  /** Chosen by the employee, never by HR. */
  password: z.string().min(8).max(256),
  tenantSlug: z.string().min(1).max(64).optional(),
});

export type ActivateAccountRequest = z.infer<typeof ActivateAccountRequest>;
