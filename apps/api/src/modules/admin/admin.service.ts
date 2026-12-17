import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { isRole, Role } from "@rfapp/policy";
import type {
  AssignShiftRequest,
  CreateEmployeeRequest,
  CreateEmployeeResponse,
  CreateHolidayRequest,
  CreateShiftRequest,
  CreateSiteRequest,
  EmployeeView,
  HolidayView,
  ShiftAssignmentView,
  ShiftView,
  UpdateEmployeeRequest,
  UpdateShiftRequest,
  UpdateSiteRequest,
} from "@rfapp/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { type Database, DB } from "../../db/db.module.js";
import {
  biometricEnrollments,
  devices,
  employees,
  holidays,
  shiftAssignments,
  shifts,
  sites,
  userRoles,
  users,
} from "../../db/schema.js";
import type { AuthContext } from "../../security/auth-context.js";
// Value import: AuditService is constructor-injected (see scripts/check-di-imports.mjs).
import { AuditService } from "../audit/audit.service.js";
import { hashPassword } from "../identity/password.js";
import { generateInviteCode, hashInviteCode, inviteExpiryFrom } from "./invite.js";

export interface SiteView {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  active: boolean;
  /** Active employees currently assigned to this office. */
  employeeCount: number;
  /** Polygon fence vertices; replaces the radius check when present. */
  polygon: Array<{ lat: number; lng: number }> | null;
  hasPolygon: boolean;
}

/**
 * HR-side employee administration.
 *
 * This module deliberately creates only the *record*: identity, name, code,
 * site, manager, roles. Password, device key and face template are produced on
 * the employee's own phone during activation/enrolment, so HR can never
 * impersonate an employee or plant biometrics.
 */
@Injectable()
export class AdminService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  async list(auth: AuthContext): Promise<EmployeeView[]> {
    const rows = await this.db
      .select({
        id: employees.id,
        userId: employees.userId,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
        email: users.email,
        status: users.status,
        siteId: employees.siteId,
        siteName: sites.name,
        managerId: employees.managerId,
        createdAt: employees.createdAt,
      })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .leftJoin(sites, eq(sites.id, employees.siteId))
      .where(eq(employees.tenantId, auth.tenantId))
      .orderBy(asc(employees.employeeCode));

    return this.attachFacts(auth.tenantId, rows);
  }

  async create(auth: AuthContext, input: CreateEmployeeRequest): Promise<CreateEmployeeResponse> {
    const email = input.email.trim().toLowerCase();
    const employeeCode = input.employeeCode.trim();
    const roles = input.roles?.length ? input.roles : [Role.EMPLOYEE];

    for (const role of roles) {
      if (!isRole(role)) throw new BadRequestException(`unknown role: ${role}`);
    }
    this.assertCanAssignRoles(auth, roles);

    const [existingUser] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.tenantId, auth.tenantId), eq(users.email, email)))
      .limit(1);
    if (existingUser) {
      throw new ConflictException("an account with this email already exists");
    }

    const [existingCode] = await this.db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.employeeCode, employeeCode)))
      .limit(1);
    if (existingCode) {
      throw new ConflictException("this employee code is already in use");
    }

    if (input.siteId) await this.requireSite(auth.tenantId, input.siteId);
    if (input.managerId) await this.requireEmployee(auth.tenantId, input.managerId);

    // HR never chooses the password. This placeholder is a hash of random bytes,
    // so the account cannot be signed into until the employee activates it.
    const unusablePassword = await hashPassword(randomBytes(32).toString("base64"));
    const inviteCode = generateInviteCode();
    const inviteExpiresAt = inviteExpiryFrom();

    const employeeId = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          tenantId: auth.tenantId,
          email,
          passwordHash: unusablePassword,
          status: "invited",
          inviteCodeHash: hashInviteCode(inviteCode),
          inviteExpiresAt,
        })
        .returning({ id: users.id });
      if (!user) throw new BadRequestException("could not create the account");

      const [employee] = await tx
        .insert(employees)
        .values({
          tenantId: auth.tenantId,
          userId: user.id,
          employeeCode,
          fullName: input.fullName.trim(),
          siteId: input.siteId ?? null,
          managerId: input.managerId ?? null,
        })
        .returning({ id: employees.id });
      if (!employee) throw new BadRequestException("could not create the employee record");

      await tx
        .insert(userRoles)
        .values(roles.map((role) => ({ userId: user.id, role })))
        .onConflictDoNothing();

      return employee.id;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "employee.create",
      resource: `employee:${employeeId}`,
      detail: { email, employeeCode, roles, siteId: input.siteId ?? null },
    });

    const employee = await this.viewOf(auth, employeeId);

    return { employee, inviteCode, inviteExpiresAt: inviteExpiresAt.toISOString() };
  }

  /**
   * Correct an employee record after onboarding.
   *
   * The employee code is immutable: payroll and the attendance chain key on it.
   * Changing your own roles is refused so nobody can quietly escalate or lock
   * themselves out, and the last active super admin cannot lose the role.
   */
  async update(
    auth: AuthContext,
    employeeId: string,
    input: UpdateEmployeeRequest,
  ): Promise<EmployeeView> {
    const employee = await this.requireEmployee(auth.tenantId, employeeId);

    const fullName = input.fullName?.trim();
    if (fullName !== undefined && fullName.length === 0) {
      throw new BadRequestException("full name cannot be empty");
    }

    const roles = input.roles;
    if (roles) {
      for (const role of roles) {
        if (!isRole(role)) throw new BadRequestException(`unknown role: ${role}`);
      }
      this.assertCanAssignRoles(auth, roles);
      if (employee.userId === auth.userId) {
        throw new BadRequestException("you cannot change your own access level");
      }
      if (!roles.includes(Role.SUPER_ADMIN)) {
        const current = await this.db
          .select({ role: userRoles.role })
          .from(userRoles)
          .where(eq(userRoles.userId, employee.userId));
        if (current.some((row) => row.role === Role.SUPER_ADMIN)) {
          const activeSuperAdmins = await this.db
            .select({ userId: userRoles.userId })
            .from(userRoles)
            .innerJoin(users, eq(users.id, userRoles.userId))
            .where(
              and(
                eq(users.tenantId, auth.tenantId),
                eq(userRoles.role, Role.SUPER_ADMIN),
                eq(users.status, "active"),
              ),
            );
          if (activeSuperAdmins.length <= 1) {
            throw new BadRequestException("cannot remove the last active super admin");
          }
        }
      }
    }

    if (input.siteId) await this.requireSite(auth.tenantId, input.siteId);
    if (input.managerId) {
      if (input.managerId === employeeId) {
        throw new BadRequestException("an employee cannot be their own manager");
      }
      await this.requireEmployee(auth.tenantId, input.managerId);
    }

    const patch: { fullName?: string; siteId?: string | null; managerId?: string | null } = {};
    if (fullName !== undefined) patch.fullName = fullName;
    if (input.siteId !== undefined) patch.siteId = input.siteId ?? null;
    if (input.managerId !== undefined) patch.managerId = input.managerId ?? null;

    await this.db.transaction(async (tx) => {
      if (Object.keys(patch).length > 0) {
        await tx.update(employees).set(patch).where(eq(employees.id, employeeId));
      }
      if (roles) {
        await tx.delete(userRoles).where(eq(userRoles.userId, employee.userId));
        await tx
          .insert(userRoles)
          .values(roles.map((role) => ({ userId: employee.userId, role })))
          .onConflictDoNothing();
      }
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "employee.update",
      resource: `employee:${employeeId}`,
      detail: {
        email: employee.email,
        fullName: patch.fullName ?? null,
        siteId: input.siteId === undefined ? "unchanged" : (input.siteId ?? null),
        managerId: input.managerId === undefined ? "unchanged" : (input.managerId ?? null),
        roles: roles ?? "unchanged",
      },
    });

    return this.viewOf(auth, employeeId);
  }

  /**
   * Regenerate the invite code for an employee who has not activated yet.
   *
   * This is not a password reset: an active account must go through a separate,
   * audited reset flow, otherwise HR could take over an existing account.
   */
  async reissueInvite(auth: AuthContext, employeeId: string): Promise<CreateEmployeeResponse> {
    const employee = await this.requireEmployee(auth.tenantId, employeeId);
    const [user] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.id, employee.userId))
      .limit(1);
    if (!user) throw new NotFoundException("account not found");
    if (user.status !== "invited") {
      throw new BadRequestException(
        "this employee has already activated; use the password reset flow",
      );
    }

    const inviteCode = generateInviteCode();
    const inviteExpiresAt = inviteExpiryFrom();

    await this.db
      .update(users)
      .set({ inviteCodeHash: hashInviteCode(inviteCode), inviteExpiresAt })
      .where(eq(users.id, user.id));

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "employee.invite.reissue",
      resource: `employee:${employeeId}`,
      detail: { email: employee.email },
    });

    return {
      employee: await this.viewOf(auth, employeeId),
      inviteCode,
      inviteExpiresAt: inviteExpiresAt.toISOString(),
    };
  }

  /**
   * Remove an employee from the active workforce.
   *
   * Attendance evidence is append-only and hash-chained, so removal is a soft
   * delete: the account can no longer sign in, its devices are revoked and its
   * face template deactivated, but the attendance chain and leave history stay
   * intact for payroll and audit. The last active super admin can never be
   * removed, and HR cannot remove their own account.
   */
  async deactivate(auth: AuthContext, employeeId: string): Promise<EmployeeView> {
    const employee = await this.requireEmployee(auth.tenantId, employeeId);
    if (employee.userId === auth.userId) {
      throw new BadRequestException("you cannot remove your own account");
    }

    const [user] = await this.db
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.id, employee.userId))
      .limit(1);
    if (!user) throw new NotFoundException("account not found");

    const targetRoles = await this.db
      .select({ role: userRoles.role })
      .from(userRoles)
      .where(eq(userRoles.userId, employee.userId));
    if (targetRoles.some((row) => row.role === Role.SUPER_ADMIN)) {
      const superAdmins = await this.db
        .select({ userId: userRoles.userId, status: users.status })
        .from(userRoles)
        .innerJoin(users, eq(users.id, userRoles.userId))
        .where(
          and(
            eq(users.tenantId, auth.tenantId),
            eq(userRoles.role, Role.SUPER_ADMIN),
            eq(users.status, "active"),
          ),
        );
      if (superAdmins.length <= 1) {
        throw new BadRequestException("cannot remove the last active super admin");
      }
    }

    if (user.status === "suspended") {
      // Already removed: idempotent for a double click.
      return this.viewOf(auth, employeeId);
    }

    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ status: "suspended" }).where(eq(users.id, user.id));
      await tx.update(employees).set({ status: "suspended" }).where(eq(employees.id, employeeId));
      await tx
        .update(devices)
        .set({ status: "revoked" })
        .where(and(eq(devices.tenantId, auth.tenantId), eq(devices.userId, employee.userId)));
      await tx
        .update(biometricEnrollments)
        .set({ active: false })
        .where(
          and(
            eq(biometricEnrollments.tenantId, auth.tenantId),
            eq(biometricEnrollments.userId, employee.userId),
          ),
        );
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "employee.deactivate",
      resource: `employee:${employeeId}`,
      detail: { email: employee.email, actorUserId: auth.userId },
    });

    return this.viewOf(auth, employeeId);
  }

  /** Sites are needed by the create form; kept here so HR does not need policy CRUD. */
  async listSites(auth: AuthContext): Promise<SiteView[]> {
    const rows = await this.db
      .select({
        id: sites.id,
        name: sites.name,
        lat: sites.lat,
        lng: sites.lng,
        radiusMeters: sites.radiusMeters,
        active: sites.active,
        polygon: sites.polygon,
      })
      .from(sites)
      .where(eq(sites.tenantId, auth.tenantId))
      .orderBy(asc(sites.name));

    const counts = await this.db
      .select({ siteId: employees.siteId, count: sql<number>`count(*)::int` })
      .from(employees)
      .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.status, "active")))
      .groupBy(employees.siteId);

    const bySite = new Map(counts.map((row) => [row.siteId, row.count]));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      lat: Number(row.lat),
      lng: Number(row.lng),
      radiusMeters: row.radiusMeters,
      active: row.active,
      employeeCount: bySite.get(row.id) ?? 0,
      polygon: row.polygon ?? null,
      hasPolygon: (row.polygon?.length ?? 0) >= 3,
    }));
  }

  private assertCanAssignRoles(auth: AuthContext, roles: readonly string[]): void {
    const restricted: readonly string[] = [Role.SUPER_ADMIN, Role.PAYROLL, Role.AUDITOR];
    if (!auth.roles.includes(Role.SUPER_ADMIN) && roles.some((role) => restricted.includes(role))) {
      throw new ForbiddenException("only a super admin can assign super_admin, payroll or auditor");
    }
  }

  async resetFace(auth: AuthContext, employeeId: string): Promise<EmployeeView> {
    const employee = await this.requireEmployee(auth.tenantId, employeeId);
    await this.db
      .update(biometricEnrollments)
      .set({ active: false })
      .where(
        and(
          eq(biometricEnrollments.tenantId, auth.tenantId),
          eq(biometricEnrollments.userId, employee.userId),
          eq(biometricEnrollments.kind, "face"),
          eq(biometricEnrollments.active, true),
        ),
      );
    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "employee.face_reset",
      resource: `employee:${employeeId}`,
      detail: { email: employee.email },
    });
    return this.viewOf(auth, employeeId);
  }

  async revokeDevices(auth: AuthContext, employeeId: string): Promise<EmployeeView> {
    const employee = await this.requireEmployee(auth.tenantId, employeeId);
    await this.db
      .update(devices)
      .set({ status: "revoked" })
      .where(
        and(
          eq(devices.tenantId, auth.tenantId),
          eq(devices.userId, employee.userId),
          eq(devices.status, "active"),
        ),
      );
    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "device.revoke_all",
      resource: `employee:${employeeId}`,
      detail: { email: employee.email },
    });
    return this.viewOf(auth, employeeId);
  }

  /**
   * Mirror the site's polygon jsonb into its PostGIS geography(Polygon)
   * column, or clear the column when the polygon is removed.
   */
  private async syncPolygonGeog(
    executor: Pick<Database, "execute">,
    siteId: string,
    polygon: CreateSiteRequest["polygon"],
  ) {
    if (!polygon || polygon.length < 3) {
      await executor.execute(sql`UPDATE sites SET geog_polygon = NULL WHERE id = ${siteId}::uuid`);
      return;
    }
    const polygonJson = JSON.stringify(polygon);
    const validRes = await executor.execute(sql`
      SELECT ST_IsValid(
        ST_SetSRID(ST_MakePolygon(ST_AddPoint(
          ST_MakeLine(ST_SetSRID(ST_MakePoint((v ->> 'lng')::double precision, (v ->> 'lat')::double precision), 4326) ORDER BY o),
          (SELECT ST_SetSRID(ST_MakePoint((j.v ->> 'lng')::double precision, (j.v ->> 'lat')::double precision), 4326)
           FROM jsonb_array_elements(${polygonJson}::jsonb) WITH ORDINALITY AS j(v, o)
           WHERE j.o = 1)
        )), 4326)
      ) AS valid
      FROM jsonb_array_elements(${polygonJson}::jsonb) WITH ORDINALITY AS t(v, o)
    `);
    const validRow = (
      Array.isArray(validRes)
        ? validRes[0]
        : (validRes as { rows?: Array<{ valid?: boolean }> }).rows?.[0]
    ) as { valid?: boolean } | undefined;
    if (!validRow?.valid) {
      throw new BadRequestException("site polygon is self-intersecting or invalid");
    }
    await executor.execute(sql`
      UPDATE sites
      SET geog_polygon = (
        SELECT ST_SetSRID(ST_MakePolygon(ST_AddPoint(
          ST_MakeLine(ST_SetSRID(ST_MakePoint((v ->> 'lng')::double precision, (v ->> 'lat')::double precision), 4326) ORDER BY o),
          (SELECT ST_SetSRID(ST_MakePoint((j.v ->> 'lng')::double precision, (j.v ->> 'lat')::double precision), 4326)
           FROM jsonb_array_elements(${polygonJson}::jsonb) WITH ORDINALITY AS j(v, o)
           WHERE j.o = 1)
        )), 4326)::geography
        FROM jsonb_array_elements(${polygonJson}::jsonb) WITH ORDINALITY AS t(v, o)
      )
      WHERE id = ${siteId}::uuid
    `);
  }

  /**
   * Create an office location. Coordinates are stored at 6 decimal places
   * (~11 cm), well below the 10–30 m fence, and the radius is validated in the
   * shared contract before it reaches the database check constraint.
   */
  async createSite(auth: AuthContext, input: CreateSiteRequest): Promise<SiteView> {
    const siteId = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(sites)
        .values({
          tenantId: auth.tenantId,
          name: input.name.trim(),
          lat: input.lat.toFixed(6),
          lng: input.lng.toFixed(6),
          radiusMeters: input.radiusMeters,
          bssids: [],
          polygon: input.polygon ?? null,
        })
        .returning({ id: sites.id });
      if (!created) throw new BadRequestException("could not create site");
      await this.syncPolygonGeog(tx, created.id, input.polygon);
      return created.id;
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "site.create",
      resource: `site:${siteId}`,
      detail: {
        name: input.name.trim(),
        lat: input.lat,
        lng: input.lng,
        radiusMeters: input.radiusMeters,
      },
    });

    return this.siteViewOf(auth.tenantId, siteId);
  }

  /** Edit an office location; every change is audited with before/after values. */
  async updateSite(auth: AuthContext, siteId: string, input: UpdateSiteRequest): Promise<SiteView> {
    const [existing] = await this.db
      .select()
      .from(sites)
      .where(and(eq(sites.tenantId, auth.tenantId), eq(sites.id, siteId)))
      .limit(1);
    if (!existing) throw new NotFoundException("site not found");

    const patch: {
      name?: string;
      lat?: string;
      lng?: string;
      radiusMeters?: number;
      active?: boolean;
      polygon?: Array<{ lat: number; lng: number }> | null;
    } = {};
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.lat !== undefined) patch.lat = input.lat.toFixed(6);
    if (input.lng !== undefined) patch.lng = input.lng.toFixed(6);
    if (input.radiusMeters !== undefined) patch.radiusMeters = input.radiusMeters;
    if (input.active !== undefined) patch.active = input.active;
    if (input.polygon !== undefined) patch.polygon = input.polygon ?? null;

    if (Object.keys(patch).length === 0) {
      throw new BadRequestException("at least one field is required");
    }

    await this.db.transaction(async (tx) => {
      await tx.update(sites).set(patch).where(eq(sites.id, siteId));
      if (input.polygon !== undefined) {
        await this.syncPolygonGeog(tx, siteId, input.polygon);
      }
    });

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "site.update",
      resource: `site:${siteId}`,
      detail: {
        before: {
          name: existing.name,
          lat: Number(existing.lat),
          lng: Number(existing.lng),
          radiusMeters: existing.radiusMeters,
          active: existing.active,
        },
        after: input,
      },
    });

    return this.siteViewOf(auth.tenantId, siteId);
  }

  // ----------------------------------------------------------------- helpers

  private async viewOf(auth: AuthContext, employeeId: string): Promise<EmployeeView> {
    const [row] = await this.db
      .select({
        id: employees.id,
        userId: employees.userId,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
        email: users.email,
        status: users.status,
        siteId: employees.siteId,
        siteName: sites.name,
        managerId: employees.managerId,
        createdAt: employees.createdAt,
      })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .leftJoin(sites, eq(sites.id, employees.siteId))
      .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.id, employeeId)))
      .limit(1);
    if (!row) throw new NotFoundException("employee not found");
    const [view] = await this.attachFacts(auth.tenantId, [row]);
    if (!view) throw new NotFoundException("employee not found");
    return view;
  }

  /** Batch-load roles, face enrolments and devices for a page of employees. */
  private async attachFacts(
    tenantId: string,
    rows: Array<{
      id: string;
      userId: string;
      fullName: string;
      employeeCode: string;
      email: string;
      status: string;
      siteId: string | null;
      siteName: string | null;
      managerId: string | null;
      createdAt: Date;
    }>,
  ): Promise<EmployeeView[]> {
    if (rows.length === 0) return [];
    const userIds = rows.map((row) => row.userId);
    const managerIds = [
      ...new Set(rows.map((r) => r.managerId).filter((id): id is string => Boolean(id))),
    ];

    const [roleRows, faceRows, deviceRows, managerRows] = await Promise.all([
      this.db
        .select({ userId: userRoles.userId, role: userRoles.role })
        .from(userRoles)
        .where(inArray(userRoles.userId, userIds)),
      this.db
        .select({ userId: biometricEnrollments.userId })
        .from(biometricEnrollments)
        .where(
          and(
            eq(biometricEnrollments.tenantId, tenantId),
            eq(biometricEnrollments.kind, "face"),
            eq(biometricEnrollments.active, true),
            inArray(biometricEnrollments.userId, userIds),
          ),
        ),
      this.db
        .select({ userId: devices.userId })
        .from(devices)
        .where(
          and(
            eq(devices.tenantId, tenantId),
            eq(devices.status, "active"),
            inArray(devices.userId, userIds),
          ),
        ),
      managerIds.length > 0
        ? this.db
            .select({ id: employees.id, fullName: employees.fullName })
            .from(employees)
            .where(and(eq(employees.tenantId, tenantId), inArray(employees.id, managerIds)))
        : Promise.resolve([]),
    ]);

    const managerNames = new Map(managerRows.map((m) => [m.id, m.fullName]));

    const roles = new Map<string, string[]>();
    for (const row of roleRows) {
      const list = roles.get(row.userId) ?? [];
      list.push(row.role);
      roles.set(row.userId, list);
    }

    const faces = new Set(faceRows.map((row) => row.userId));
    const deviceCounts = new Map<string, number>();
    for (const row of deviceRows) {
      deviceCounts.set(row.userId, (deviceCounts.get(row.userId) ?? 0) + 1);
    }

    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      fullName: row.fullName,
      employeeCode: row.employeeCode,
      email: row.email,
      status: row.status,
      siteId: row.siteId,
      siteName: row.siteName,
      managerId: row.managerId,
      managerName: row.managerId ? (managerNames.get(row.managerId) ?? null) : null,
      roles: (roles.get(row.userId) ?? []).sort(),
      faceEnrolled: faces.has(row.userId),
      deviceCount: deviceCounts.get(row.userId) ?? 0,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  private async siteViewOf(tenantId: string, siteId: string): Promise<SiteView> {
    const [row] = await this.db
      .select({
        id: sites.id,
        name: sites.name,
        lat: sites.lat,
        lng: sites.lng,
        radiusMeters: sites.radiusMeters,
        active: sites.active,
        polygon: sites.polygon,
      })
      .from(sites)
      .where(and(eq(sites.tenantId, tenantId), eq(sites.id, siteId)))
      .limit(1);
    if (!row) throw new NotFoundException("site not found");

    const [count] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(employees)
      .where(
        and(
          eq(employees.tenantId, tenantId),
          eq(employees.siteId, siteId),
          eq(employees.status, "active"),
        ),
      );

    return {
      id: row.id,
      name: row.name,
      lat: Number(row.lat),
      lng: Number(row.lng),
      radiusMeters: row.radiusMeters,
      active: row.active,
      employeeCount: count?.count ?? 0,
      polygon: row.polygon ?? null,
      hasPolygon: (row.polygon?.length ?? 0) >= 3,
    };
  }

  async listShifts(auth: AuthContext): Promise<ShiftView[]> {
    const rows = await this.db
      .select()
      .from(shifts)
      .where(eq(shifts.tenantId, auth.tenantId))
      .orderBy(asc(shifts.name));

    const counts = await this.db
      .select({ shiftId: shiftAssignments.shiftId, count: sql<number>`count(*)::int` })
      .from(shiftAssignments)
      .where(eq(shiftAssignments.tenantId, auth.tenantId))
      .groupBy(shiftAssignments.shiftId);
    const countByShift = new Map(counts.map((row) => [row.shiftId, row.count]));

    return rows.map((row) => this.toShiftView(row, countByShift.get(row.id) ?? 0));
  }

  async createShift(auth: AuthContext, input: CreateShiftRequest): Promise<ShiftView> {
    const [existing] = await this.db
      .select({ id: shifts.id })
      .from(shifts)
      .where(and(eq(shifts.tenantId, auth.tenantId), eq(shifts.name, input.name)))
      .limit(1);
    if (existing) throw new ConflictException("a shift with this name already exists");

    const [created] = await this.db
      .insert(shifts)
      .values({
        tenantId: auth.tenantId,
        name: input.name,
        segments: input.segments,
        graceMinutes: input.graceMinutes,
        earlyExitGraceMinutes: input.earlyExitGraceMinutes,
        halfDayMinutes: input.halfDayMinutes,
        fullDayMinutes: input.fullDayMinutes,
        overtimeAfterMinutes: input.overtimeAfterMinutes,
      })
      .returning();

    if (!created) throw new BadRequestException("shift could not be created");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "shift.create",
      resource: `shift:${created.id}`,
      detail: { name: created.name, segments: created.segments },
    });

    return this.toShiftView(created, 0);
  }

  async updateShift(
    auth: AuthContext,
    shiftId: string,
    input: UpdateShiftRequest,
  ): Promise<ShiftView> {
    const [before] = await this.db
      .select()
      .from(shifts)
      .where(and(eq(shifts.tenantId, auth.tenantId), eq(shifts.id, shiftId)))
      .limit(1);
    if (!before) throw new NotFoundException("shift not found");

    if (input.name && input.name !== before.name) {
      const [duplicate] = await this.db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.tenantId, auth.tenantId), eq(shifts.name, input.name)))
        .limit(1);
      if (duplicate) throw new ConflictException("a shift with this name already exists");
    }

    const patch: Partial<typeof shifts.$inferInsert> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.segments !== undefined) patch.segments = input.segments;
    if (input.graceMinutes !== undefined) patch.graceMinutes = input.graceMinutes;
    if (input.earlyExitGraceMinutes !== undefined) {
      patch.earlyExitGraceMinutes = input.earlyExitGraceMinutes;
    }
    if (input.halfDayMinutes !== undefined) patch.halfDayMinutes = input.halfDayMinutes;
    if (input.fullDayMinutes !== undefined) patch.fullDayMinutes = input.fullDayMinutes;
    if (input.overtimeAfterMinutes !== undefined) {
      patch.overtimeAfterMinutes = input.overtimeAfterMinutes;
    }
    if (input.active !== undefined) patch.active = input.active;

    const [updated] = await this.db
      .update(shifts)
      .set(patch)
      .where(and(eq(shifts.tenantId, auth.tenantId), eq(shifts.id, shiftId)))
      .returning();
    if (!updated) throw new NotFoundException("shift not found");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "shift.update",
      resource: `shift:${shiftId}`,
      detail: {
        before: { name: before.name, segments: before.segments, active: before.active },
        after: { name: updated.name, segments: updated.segments, active: updated.active },
      },
    });

    const [count] = await this.db
      .select({ value: sql<number>`count(*)::int` })
      .from(shiftAssignments)
      .where(
        and(eq(shiftAssignments.tenantId, auth.tenantId), eq(shiftAssignments.shiftId, shiftId)),
      );

    return this.toShiftView(updated, count?.value ?? 0);
  }

  async listHolidays(auth: AuthContext): Promise<HolidayView[]> {
    const rows = await this.db
      .select()
      .from(holidays)
      .where(eq(holidays.tenantId, auth.tenantId))
      .orderBy(asc(holidays.date));
    return rows.map((row) => ({ id: row.id, date: row.date, name: row.name }));
  }

  async createHoliday(auth: AuthContext, input: CreateHolidayRequest): Promise<HolidayView> {
    const [existing] = await this.db
      .select({ id: holidays.id })
      .from(holidays)
      .where(and(eq(holidays.tenantId, auth.tenantId), eq(holidays.date, input.date)))
      .limit(1);
    if (existing) throw new ConflictException("a holiday already exists on that date");

    const [created] = await this.db
      .insert(holidays)
      .values({ tenantId: auth.tenantId, date: input.date, name: input.name })
      .returning();
    if (!created) throw new BadRequestException("holiday could not be created");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "holiday.create",
      resource: `holiday:${created.id}`,
      detail: { date: created.date, name: created.name },
    });

    return { id: created.id, date: created.date, name: created.name };
  }

  async deleteHoliday(auth: AuthContext, holidayId: string): Promise<{ deleted: true }> {
    const [deleted] = await this.db
      .delete(holidays)
      .where(and(eq(holidays.tenantId, auth.tenantId), eq(holidays.id, holidayId)))
      .returning({ id: holidays.id, date: holidays.date, name: holidays.name });
    if (!deleted) throw new NotFoundException("holiday not found");

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "holiday.delete",
      resource: `holiday:${deleted.id}`,
      detail: { date: deleted.date, name: deleted.name },
    });

    return { deleted: true };
  }

  async assignShift(auth: AuthContext, input: AssignShiftRequest): Promise<ShiftAssignmentView> {
    if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
      throw new BadRequestException("effectiveTo cannot be before effectiveFrom");
    }

    await this.requireEmployee(auth.tenantId, input.employeeId);
    const [shift] = await this.db
      .select({ id: shifts.id, name: shifts.name })
      .from(shifts)
      .where(and(eq(shifts.tenantId, auth.tenantId), eq(shifts.id, input.shiftId)))
      .limit(1);
    if (!shift) throw new BadRequestException("shift not found");

    const existing = await this.db
      .select({
        effectiveFrom: shiftAssignments.effectiveFrom,
        effectiveTo: shiftAssignments.effectiveTo,
      })
      .from(shiftAssignments)
      .where(
        and(
          eq(shiftAssignments.tenantId, auth.tenantId),
          eq(shiftAssignments.employeeId, input.employeeId),
        ),
      );

    const newEnd = input.effectiveTo ?? "9999-12-31";
    const overlap = existing.some(
      (row) =>
        row.effectiveFrom <= newEnd && (row.effectiveTo ?? "9999-12-31") >= input.effectiveFrom,
    );
    if (overlap) {
      throw new ConflictException("this employee already has a shift covering that period");
    }

    const [created] = await this.db
      .insert(shiftAssignments)
      .values({
        tenantId: auth.tenantId,
        employeeId: input.employeeId,
        shiftId: input.shiftId,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
      })
      .returning();
    if (!created) throw new BadRequestException("shift assignment could not be created");

    const [employee] = await this.db
      .select({ fullName: employees.fullName, code: employees.employeeCode })
      .from(employees)
      .where(and(eq(employees.tenantId, auth.tenantId), eq(employees.id, input.employeeId)))
      .limit(1);

    await this.audit.record({
      tenantId: auth.tenantId,
      actorId: auth.userId,
      action: "shift.assign",
      resource: `employee:${input.employeeId}`,
      detail: {
        shiftId: input.shiftId,
        shiftName: shift.name,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo ?? null,
      },
    });

    return {
      id: created.id,
      employeeId: created.employeeId,
      employeeName: employee?.fullName ?? "",
      employeeCode: employee?.code ?? "",
      shiftId: created.shiftId,
      shiftName: shift.name,
      effectiveFrom: created.effectiveFrom,
      effectiveTo: created.effectiveTo,
    };
  }

  async listShiftAssignments(
    auth: AuthContext,
    employeeId?: string,
  ): Promise<ShiftAssignmentView[]> {
    const filters = [eq(shiftAssignments.tenantId, auth.tenantId)];
    if (employeeId) filters.push(eq(shiftAssignments.employeeId, employeeId));

    const rows = await this.db
      .select({
        id: shiftAssignments.id,
        employeeId: shiftAssignments.employeeId,
        employeeName: employees.fullName,
        employeeCode: employees.employeeCode,
        shiftId: shiftAssignments.shiftId,
        shiftName: shifts.name,
        effectiveFrom: shiftAssignments.effectiveFrom,
        effectiveTo: shiftAssignments.effectiveTo,
      })
      .from(shiftAssignments)
      .innerJoin(employees, eq(employees.id, shiftAssignments.employeeId))
      .innerJoin(shifts, eq(shifts.id, shiftAssignments.shiftId))
      .where(and(...filters))
      .orderBy(asc(shiftAssignments.effectiveFrom));

    return rows.map((row) => ({
      id: row.id,
      employeeId: row.employeeId,
      employeeName: row.employeeName,
      employeeCode: row.employeeCode,
      shiftId: row.shiftId,
      shiftName: row.shiftName,
      effectiveFrom: row.effectiveFrom,
      effectiveTo: row.effectiveTo,
    }));
  }

  private toShiftView(row: typeof shifts.$inferSelect, assignedCount: number): ShiftView {
    return {
      id: row.id,
      name: row.name,
      segments: row.segments,
      graceMinutes: row.graceMinutes,
      earlyExitGraceMinutes: row.earlyExitGraceMinutes,
      halfDayMinutes: row.halfDayMinutes,
      fullDayMinutes: row.fullDayMinutes,
      overtimeAfterMinutes: row.overtimeAfterMinutes,
      active: row.active,
      assignedCount,
    };
  }

  private async requireSite(tenantId: string, siteId: string): Promise<void> {
    const [site] = await this.db
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.tenantId, tenantId), eq(sites.id, siteId)))
      .limit(1);
    if (!site) throw new BadRequestException("site not found");
  }

  private async requireEmployee(
    tenantId: string,
    employeeId: string,
  ): Promise<{ id: string; userId: string; email: string }> {
    const [row] = await this.db
      .select({ id: employees.id, userId: employees.userId, email: users.email })
      .from(employees)
      .innerJoin(users, eq(users.id, employees.userId))
      .where(and(eq(employees.tenantId, tenantId), eq(employees.id, employeeId)))
      .limit(1);
    if (!row) throw new NotFoundException("employee not found");
    return row;
  }
}
