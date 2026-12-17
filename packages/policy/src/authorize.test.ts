import { AssuranceLevel } from "@rfapp/shared";
import { describe, expect, it } from "vitest";
import { authorize, effectivePermissions, requiredAalFor } from "./authorize.js";
import { Permission } from "./permissions.js";
import { Role } from "./roles.js";

const AAL1 = AssuranceLevel.AAL1;
const AAL2 = AssuranceLevel.AAL2;

describe("assurance levels", () => {
  it("requires AAL2 for punch and leave applications", () => {
    expect(requiredAalFor(Permission.ATTENDANCE_PUNCH)).toBe(AAL2);
    expect(requiredAalFor(Permission.LEAVE_APPLY)).toBe(AAL2);
    expect(requiredAalFor(Permission.LEAVE_CANCEL)).toBe(AAL2);
  });

  it("keeps read-only self-service at AAL1", () => {
    expect(requiredAalFor(Permission.ATTENDANCE_READ_SELF)).toBe(AAL1);
    expect(requiredAalFor(Permission.PAYSLIP_READ_SELF)).toBe(AAL1);
  });

  it("lets the HR portal manage employees and attendance at AAL1", () => {
    // These happen in a browser session with no step-up hardware. They are
    // permission-checked, require a reason where they change evidence, and are
    // audited; they grant no biometric authority.
    expect(requiredAalFor(Permission.EMPLOYEE_READ)).toBe(AAL1);
    expect(requiredAalFor(Permission.EMPLOYEE_WRITE)).toBe(AAL1);
    expect(requiredAalFor(Permission.SITE_WRITE)).toBe(AAL1);
    expect(requiredAalFor(Permission.ATTENDANCE_SETTINGS_WRITE)).toBe(AAL1);
    expect(requiredAalFor(Permission.ATTENDANCE_EDIT)).toBe(AAL1);
    expect(requiredAalFor(Permission.LEAVE_APPROVE)).toBe(AAL1);
  });

  it("keeps the audit log readable in the portal at AAL1", () => {
    // Read-only and restricted to auditor / super admin. The log is
    // hash-chained, so tampering stays detectable without a biometric gate.
    expect(requiredAalFor(Permission.AUDIT_READ)).toBe(AAL1);
  });

  it("runs the monthly payroll lock from the portal at AAL1", () => {
    // The monthly lock freezes computed attendance figures; it moves no money.
    // It is payroll-role-only, requires a written reason, is one-way with an
    // audited super-admin re-open, and writes an immutable snapshot.
    expect(requiredAalFor(Permission.PAYROLL_READ)).toBe(AAL1);
    expect(requiredAalFor(Permission.PAYROLL_RUN)).toBe(AAL1);
    expect(requiredAalFor(Permission.PAYROLL_EXPORT)).toBe(AAL1);
  });
});

describe("authorize", () => {
  it("blocks punching at AAL1", () => {
    const decision = authorize({
      roles: [Role.EMPLOYEE],
      permission: Permission.ATTENDANCE_PUNCH,
      aal: AAL1,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("insufficient_assurance");
    expect(decision.requiredAal).toBe(AAL2);
  });

  it("allows punching at AAL2", () => {
    const decision = authorize({
      roles: [Role.EMPLOYEE],
      permission: Permission.ATTENDANCE_PUNCH,
      aal: AAL2,
    });
    expect(decision.allowed).toBe(true);
  });

  it("prevents an employee from reading the team", () => {
    const decision = authorize({
      roles: [Role.EMPLOYEE],
      permission: Permission.ATTENDANCE_READ_TEAM,
      aal: AAL2,
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toBe("missing_role");
  });

  it("allows a manager to read the team at AAL1", () => {
    const decision = authorize({
      roles: [Role.MANAGER],
      permission: Permission.ATTENDANCE_READ_TEAM,
      aal: AAL1,
    });
    expect(decision.allowed).toBe(true);
  });

  it("lets an auditor read the audit log at AAL1 but not a plain employee", () => {
    expect(
      authorize({ roles: [Role.AUDITOR], permission: Permission.AUDIT_READ, aal: AAL1 }).allowed,
    ).toBe(true);
    expect(
      authorize({ roles: [Role.EMPLOYEE], permission: Permission.AUDIT_READ, aal: AAL2 }).allowed,
    ).toBe(false);
  });

  it("never lets payroll run without the payroll role", () => {
    expect(
      authorize({ roles: [Role.HR_ADMIN], permission: Permission.PAYROLL_RUN, aal: AAL1 }).allowed,
    ).toBe(false);
    expect(
      authorize({ roles: [Role.PAYROLL], permission: Permission.PAYROLL_RUN, aal: AAL1 }).allowed,
    ).toBe(true);
  });

  it("unions permissions across multiple roles", () => {
    const perms = effectivePermissions([Role.EMPLOYEE, Role.PAYROLL]);
    expect(perms.has(Permission.ATTENDANCE_PUNCH)).toBe(true);
    expect(perms.has(Permission.PAYROLL_EXPORT)).toBe(true);
  });
});

describe("role matrix", () => {
  it("gives HR admin the workforce toolkit", () => {
    const perms = effectivePermissions([Role.HR_ADMIN]);
    for (const permission of [
      Permission.ATTENDANCE_READ_ORG,
      Permission.ATTENDANCE_EDIT,
      Permission.EMPLOYEE_READ,
      Permission.EMPLOYEE_WRITE,
      Permission.SITE_WRITE,
      Permission.ATTENDANCE_SETTINGS_WRITE,
      Permission.LEAVE_READ_TEAM,
      Permission.LEAVE_APPROVE,
    ]) {
      expect(perms.has(permission), permission).toBe(true);
    }
    // HR admin must not be able to run payroll.
    expect(perms.has(Permission.PAYROLL_RUN)).toBe(false);
    // Nor can a payroll operator move the office geofence or the closing time.
    const payroll = effectivePermissions([Role.PAYROLL]);
    expect(payroll.has(Permission.SITE_WRITE)).toBe(false);
    expect(payroll.has(Permission.ATTENDANCE_SETTINGS_WRITE)).toBe(false);
  });

  it("gives a plain employee only self-service", () => {
    const perms = effectivePermissions([Role.EMPLOYEE]);
    for (const permission of [Permission.ATTENDANCE_READ_SELF, Permission.LEAVE_READ_SELF]) {
      expect(perms.has(permission), permission).toBe(true);
    }
    for (const permission of [
      Permission.ATTENDANCE_READ_TEAM,
      Permission.ATTENDANCE_READ_ORG,
      Permission.ATTENDANCE_EDIT,
      Permission.EMPLOYEE_READ,
      Permission.EMPLOYEE_WRITE,
      Permission.LEAVE_READ_TEAM,
      Permission.LEAVE_APPROVE,
    ]) {
      expect(perms.has(permission), permission).toBe(false);
    }
  });

  it("gives the payroll role the monthly sheet and nobody else", () => {
    const payroll = effectivePermissions([Role.PAYROLL]);
    for (const permission of [
      Permission.PAYROLL_READ,
      Permission.PAYROLL_RUN,
      Permission.PAYROLL_EXPORT,
    ]) {
      expect(payroll.has(permission), permission).toBe(true);
    }

    for (const role of [Role.EMPLOYEE, Role.MANAGER, Role.HR_ADMIN]) {
      const perms = effectivePermissions([role]);
      expect(perms.has(Permission.PAYROLL_READ), role).toBe(false);
      expect(perms.has(Permission.PAYROLL_RUN), role).toBe(false);
      expect(perms.has(Permission.PAYROLL_EXPORT), role).toBe(false);
    }
  });

  it("denies an employee the HR actions even at AAL2", () => {
    for (const permission of [
      Permission.ATTENDANCE_READ_ORG,
      Permission.ATTENDANCE_EDIT,
      Permission.EMPLOYEE_WRITE,
      Permission.SITE_WRITE,
      Permission.ATTENDANCE_SETTINGS_WRITE,
      Permission.LEAVE_APPROVE,
    ]) {
      const decision = authorize({ roles: [Role.EMPLOYEE], permission, aal: AAL2 });
      expect(decision.allowed, permission).toBe(false);
      expect(decision.reason, permission).toBe("missing_role");
    }
  });

  it("gives regional_director read-only oversight without write grants", () => {
    const perms = effectivePermissions([Role.REGIONAL_DIRECTOR]);
    for (const permission of [
      Permission.ATTENDANCE_READ_TEAM,
      Permission.ATTENDANCE_READ_ORG,
      Permission.ATTENDANCE_READ_COMMAND,
      Permission.LEAVE_READ_TEAM,
      Permission.EMPLOYEE_READ,
      Permission.POLICY_READ,
      Permission.REPORT_READ,
    ]) {
      expect(perms.has(permission), permission).toBe(true);
    }
    for (const permission of [
      Permission.ATTENDANCE_PUNCH,
      Permission.ATTENDANCE_EDIT,
      Permission.EMPLOYEE_WRITE,
      Permission.LEAVE_APPROVE,
      Permission.PAYROLL_RUN,
    ]) {
      expect(perms.has(permission), permission).toBe(false);
    }
  });

  it("gives auditor read-only oversight without device.manage", () => {
    const perms = effectivePermissions([Role.AUDITOR]);
    expect(perms.has(Permission.ATTENDANCE_READ_TEAM)).toBe(true);
    expect(perms.has(Permission.AUDIT_READ)).toBe(true);
    expect(perms.has(Permission.DEVICE_MANAGE)).toBe(false);
  });

  it("gives hr_exec site/team/employee read without org write", () => {
    const perms = effectivePermissions([Role.HR_EXEC]);
    expect(perms.has(Permission.ATTENDANCE_READ_SITE)).toBe(true);
    expect(perms.has(Permission.ATTENDANCE_READ_COMMAND)).toBe(true);
    expect(perms.has(Permission.EMPLOYEE_READ)).toBe(true);
    expect(perms.has(Permission.EMPLOYEE_WRITE)).toBe(false);
  });

  it("gives super_admin every permission", () => {
    const perms = effectivePermissions([Role.SUPER_ADMIN]);
    expect(perms.size).toBe(Object.values(Permission).length);
  });
});
