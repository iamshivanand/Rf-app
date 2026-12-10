import "dotenv/config";
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { hashPassword } from "../modules/identity/password.js";
import * as schema from "./schema.js";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://rfapp:rfapp@localhost:5432/rfapp";
const ADMIN_EMAIL = "admin@demo.local";
const MANAGER_EMAIL = "manager@demo.local";
const ADMIN_PASSWORD = "ChangeMe123!";
const SITE_LAT = 12.9716;
const SITE_LNG = 77.5946;

/** Tenant leave catalogue. A zero quota means "no cap" (e.g. unpaid). */
const LEAVE_TYPES = [
  {
    code: "casual",
    name: "Casual leave",
    annualQuotaDays: "12.0",
    accrualFrequency: "none",
    accrualDays: "0",
    carryForwardCap: "0",
    encashable: false,
  },
  {
    code: "sick",
    name: "Sick leave",
    annualQuotaDays: "10.0",
    accrualFrequency: "none",
    accrualDays: "0",
    carryForwardCap: "0",
    encashable: false,
  },
  {
    code: "earned",
    name: "Earned leave",
    annualQuotaDays: "15.0",
    accrualFrequency: "monthly",
    accrualDays: "1.25",
    carryForwardCap: "15",
    encashable: true,
  },
  {
    code: "comp_off",
    name: "Comp off",
    annualQuotaDays: "0.0",
    accrualFrequency: "none",
    accrualDays: "0",
    carryForwardCap: "0",
    encashable: false,
  },
  {
    code: "unpaid",
    name: "Unpaid leave",
    annualQuotaDays: "0.0",
    accrualFrequency: "none",
    accrualDays: "0",
    carryForwardCap: "0",
    encashable: false,
  },
  {
    code: "maternity",
    name: "Maternity leave",
    annualQuotaDays: "90.0",
    accrualFrequency: "none",
    accrualDays: "0",
    carryForwardCap: "0",
    encashable: false,
  },
  {
    code: "paternity",
    name: "Paternity leave",
    annualQuotaDays: "15.0",
    accrualFrequency: "none",
    accrualDays: "0",
    carryForwardCap: "0",
    encashable: false,
  },
] as const;

/** Deterministic, L2-normalised pseudo-embedding so the smoke test is repeatable. */
function makeEmbedding(seed: number, dimensions = 512): number[] {
  let state = seed >>> 0;
  const values: number[] = [];
  for (let index = 0; index < dimensions; index += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    values.push(state / 4_294_967_296 - 0.5);
  }
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) || 1;
  return values.map((value) => value / norm);
}

async function main(): Promise<void> {
  const client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
  const db = drizzle(client, { schema });

  try {
    const [insertedTenant] = await db
      .insert(schema.tenants)
      .values({ slug: "demo", name: "Demo Corp" })
      .onConflictDoNothing()
      .returning();

    const tenant =
      insertedTenant ??
      (await db.select().from(schema.tenants).where(eq(schema.tenants.slug, "demo")).limit(1))[0];

    if (!tenant) throw new Error("could not create or find the demo tenant");

    const passwordHash = await hashPassword(ADMIN_PASSWORD);

    await db
      .insert(schema.users)
      .values({ tenantId: tenant.id, email: ADMIN_EMAIL, passwordHash })
      .onConflictDoNothing();

    const [user] = await db
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.tenantId, tenant.id), eq(schema.users.email, ADMIN_EMAIL)))
      .limit(1);

    if (!user) throw new Error("could not create or find the demo user");

    for (const role of ["super_admin", "employee", "manager"]) {
      await db.insert(schema.userRoles).values({ userId: user.id, role }).onConflictDoNothing();
    }

    await db
      .insert(schema.employees)
      .values({
        tenantId: tenant.id,
        userId: user.id,
        employeeCode: "EMP001",
        fullName: "Demo Admin",
      })
      .onConflictDoNothing();

    const [employee] = await db
      .select()
      .from(schema.employees)
      .where(eq(schema.employees.userId, user.id))
      .limit(1);

    // A second employee so the approval workflow is exercisable: EMP001
    // reports to EMP002, and self-approval is rejected by the service.
    await db
      .insert(schema.users)
      .values({ tenantId: tenant.id, email: MANAGER_EMAIL, passwordHash })
      .onConflictDoNothing();

    const [managerUser] = await db
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.tenantId, tenant.id), eq(schema.users.email, MANAGER_EMAIL)))
      .limit(1);

    if (!managerUser) throw new Error("could not create or find the demo manager user");

    for (const role of ["employee", "manager"]) {
      await db
        .insert(schema.userRoles)
        .values({ userId: managerUser.id, role })
        .onConflictDoNothing();
    }

    await db
      .insert(schema.employees)
      .values({
        tenantId: tenant.id,
        userId: managerUser.id,
        employeeCode: "EMP002",
        fullName: "Demo Manager",
      })
      .onConflictDoNothing();

    const [managerEmployee] = await db
      .select()
      .from(schema.employees)
      .where(eq(schema.employees.userId, managerUser.id))
      .limit(1);

    if (employee && managerEmployee) {
      await db
        .update(schema.employees)
        .set({ managerId: managerEmployee.id })
        .where(eq(schema.employees.id, employee.id));
    }

    for (const type of LEAVE_TYPES) {
      await db
        .insert(schema.leaveTypes)
        .values({ tenantId: tenant.id, ...type })
        .onConflictDoUpdate({
          target: [schema.leaveTypes.tenantId, schema.leaveTypes.code],
          set: {
            accrualFrequency: type.accrualFrequency,
            accrualDays: type.accrualDays,
            carryForwardCap: type.carryForwardCap,
            encashable: type.encashable,
          },
        });
    }

    const typeRows = await db
      .select()
      .from(schema.leaveTypes)
      .where(eq(schema.leaveTypes.tenantId, tenant.id));

    const leaveYear = new Date().getUTCFullYear();
    for (const emp of [employee, managerEmployee]) {
      if (!emp) continue;
      for (const type of typeRows) {
        await db
          .insert(schema.leaveBalances)
          .values({
            tenantId: tenant.id,
            employeeId: emp.id,
            leaveTypeId: type.id,
            year: leaveYear,
            entitledDays: type.annualQuotaDays,
          })
          .onConflictDoNothing();
      }
    }

    let [site] = await db
      .select()
      .from(schema.sites)
      .where(and(eq(schema.sites.tenantId, tenant.id), eq(schema.sites.name, "HQ")))
      .limit(1);

    if (!site) {
      [site] = await db
        .insert(schema.sites)
        .values({
          tenantId: tenant.id,
          name: "HQ",
          lat: SITE_LAT.toFixed(6),
          lng: SITE_LNG.toFixed(6),
          radiusMeters: 25,
          bssids: [],
        })
        .returning();
    }

    // Give seeded employees a site so site-scoped roles (hr_exec) have a
    // boundary to work with. Existing assignments are left untouched.
    if (site) {
      await db
        .update(schema.employees)
        .set({ siteId: site.id })
        .where(and(eq(schema.employees.tenantId, tenant.id), isNull(schema.employees.siteId)));
    }

    // Default day shift + a holiday calendar + tenant time zone, so the
    // command center has something meaningful to compute on a fresh database.
    let [generalShift] = await db
      .select()
      .from(schema.shifts)
      .where(and(eq(schema.shifts.tenantId, tenant.id), eq(schema.shifts.name, "General")))
      .limit(1);

    if (!generalShift) {
      [generalShift] = await db
        .insert(schema.shifts)
        .values({
          tenantId: tenant.id,
          name: "General",
          segments: [{ start: "09:00", end: "18:00" }],
          graceMinutes: 10,
          earlyExitGraceMinutes: 10,
          halfDayMinutes: 240,
          fullDayMinutes: 480,
          overtimeAfterMinutes: 480,
        })
        .returning();
    }

    if (generalShift) {
      const staff = await db
        .select({ id: schema.employees.id })
        .from(schema.employees)
        .where(eq(schema.employees.tenantId, tenant.id));
      const assigned = await db
        .select({ employeeId: schema.shiftAssignments.employeeId })
        .from(schema.shiftAssignments)
        .where(eq(schema.shiftAssignments.tenantId, tenant.id));
      const assignedIds = new Set(assigned.map((row) => row.employeeId));

      for (const person of staff) {
        if (assignedIds.has(person.id)) continue;
        await db.insert(schema.shiftAssignments).values({
          tenantId: tenant.id,
          employeeId: person.id,
          shiftId: generalShift.id,
          effectiveFrom: "2020-01-01",
        });
      }
    }

    await db
      .insert(schema.attendanceSettings)
      .values({
        tenantId: tenant.id,
        autoPunchOutEnabled: false,
        autoPunchOutTime: "18:30",
        timeZone: "Asia/Kolkata",
      })
      .onConflictDoNothing();

    // A small fixed-date holiday calendar so the working-day leave count and
    // the command center have something to exclude on a fresh database.
    const holidayYear = new Date().getUTCFullYear();
    const demoHolidays = [
      { date: `${holidayYear}-01-26`, name: "Republic Day" },
      { date: `${holidayYear}-08-15`, name: "Independence Day" },
      { date: `${holidayYear}-10-02`, name: "Gandhi Jayanti" },
      { date: `${holidayYear + 1}-01-26`, name: "Republic Day" },
      { date: `${holidayYear + 1}-08-15`, name: "Independence Day" },
      { date: `${holidayYear + 1}-10-02`, name: "Gandhi Jayanti" },
    ];
    await db
      .insert(schema.holidays)
      .values(demoHolidays.map((holiday) => ({ tenantId: tenant.id, ...holiday })))
      .onConflictDoNothing();

    const embedding = makeEmbedding(42);
    await db
      .update(schema.biometricEnrollments)
      .set({ active: false })
      .where(
        and(
          eq(schema.biometricEnrollments.userId, user.id),
          eq(schema.biometricEnrollments.kind, "face"),
        ),
      );

    await db.insert(schema.biometricEnrollments).values({
      tenantId: tenant.id,
      userId: user.id,
      kind: "face",
      embedding,
      modelVersion: "seed-arcface-v1",
      quality: "0.990",
    });

    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const publicJwk = publicKey.export({ format: "jwk" });
    const privateJwk = privateKey.export({ format: "jwk" });

    const [device] = await db
      .insert(schema.devices)
      .values({
        tenantId: tenant.id,
        userId: user.id,
        platform: "android",
        publicKeyJwk: publicJwk as unknown as Record<string, unknown>,
        hardwareBacked: false,
      })
      .returning({ id: schema.devices.id });

    if (!device) throw new Error("could not create the demo device");

    const devDir = resolve(process.cwd(), ".dev");
    mkdirSync(devDir, { recursive: true });
    writeFileSync(
      resolve(devDir, "device-key.json"),
      `${JSON.stringify(
        {
          tenantSlug: tenant.slug,
          email: ADMIN_EMAIL,
          password: ADMIN_PASSWORD,
          userId: user.id,
          employeeId: employee?.id ?? null,
          deviceId: device.id,
          publicKeyJwk: publicJwk,
          privateKeyJwk: privateJwk,
          embedding,
          site: { lat: SITE_LAT, lng: SITE_LNG, id: site?.id ?? null },
        },
        null,
        2,
      )}\n`,
      "utf8",
    );

    console.log("Seed complete.");
    console.log(`  tenant   : ${tenant.slug} (${tenant.id})`);
    console.log(`  user     : ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
    console.log(`  employee : ${employee?.employeeCode ?? "(none)"} (${employee?.id ?? "n/a"})`);
    console.log(`  manager  : ${MANAGER_EMAIL} / ${ADMIN_PASSWORD} (EMP002)`);
    console.log(`  leave    : ${typeRows.length} types, ${leaveYear} balances seeded`);
    console.log(`  site     : HQ @ ${SITE_LAT}, ${SITE_LNG} (r=${site?.radiusMeters ?? 0}m)`);
    console.log(`  device   : ${device.id}`);
    console.log(`  key file : ${resolve(devDir, "device-key.json")}`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exitCode = 1;
});
