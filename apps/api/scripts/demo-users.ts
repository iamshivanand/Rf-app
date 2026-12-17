/**
 * Provision one demo account per role so every capability can be exercised
 * without hand-crafting users.
 *
 * Idempotent and non-destructive: it only creates the demo accounts (and their
 * employee/leave/shift rows) if missing, and resets the demo password on those
 * accounts only. It never touches biometrics, devices, attendance or audit.
 *
 * Run with the database up:  pnpm --filter @rfapp/api demo:users
 */
import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "../src/db/schema.js";
import { hashPassword } from "../src/modules/identity/password.js";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://rfapp:rfapp@localhost:55432/rfapp";
const API_URL = process.env.API_URL ?? "http://localhost:4100/api";
const DEMO_PASSWORD = "ChangeMe123!";
const TENANT_SLUG = "demo";

interface DemoAccount {
  email: string;
  code: string;
  fullName: string;
  roles: string[];
  /** Reported human label (the primary role being demonstrated). */
  label: string;
}

const ACCOUNTS: DemoAccount[] = [
  {
    email: "admin@demo.local",
    code: "EMP001",
    fullName: "Demo Admin",
    roles: ["employee", "manager", "super_admin"],
    label: "Super admin",
  },
  {
    email: "manager@demo.local",
    code: "EMP002",
    fullName: "Demo Manager",
    roles: ["employee", "manager"],
    label: "Manager",
  },
  {
    email: "employee@demo.local",
    code: "EMP003",
    fullName: "Demo Employee",
    roles: ["employee"],
    label: "Employee",
  },
  {
    email: "hrexec@demo.local",
    code: "EMP004",
    fullName: "Demo HR Executive",
    roles: ["employee", "hr_exec"],
    label: "HR executive",
  },
  {
    email: "hr@demo.local",
    code: "EMP005",
    fullName: "Demo HR Admin",
    roles: ["employee", "hr_admin"],
    label: "HR admin",
  },
  {
    email: "director@demo.local",
    code: "EMP006",
    fullName: "Demo Regional Director",
    roles: ["regional_director"],
    label: "Regional director",
  },
  {
    email: "payroll@demo.local",
    code: "EMP007",
    fullName: "Demo Payroll",
    roles: ["payroll"],
    label: "Payroll",
  },
  {
    email: "auditor@demo.local",
    code: "EMP008",
    fullName: "Demo Auditor",
    roles: ["auditor"],
    label: "Auditor",
  },
];

async function main(): Promise<void> {
  const client = postgres(DATABASE_URL, { max: 1, onnotice: () => {} });
  const db = drizzle(client, { schema });

  try {
    const [tenant] = await db
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.slug, TENANT_SLUG))
      .limit(1);
    if (!tenant) throw new Error(`tenant "${TENANT_SLUG}" not found — run db:seed first`);

    const [site] = await db
      .select()
      .from(schema.sites)
      .where(and(eq(schema.sites.tenantId, tenant.id), eq(schema.sites.name, "HQ")))
      .limit(1);

    const [generalShift] = await db
      .select()
      .from(schema.shifts)
      .where(and(eq(schema.shifts.tenantId, tenant.id), eq(schema.shifts.name, "General")))
      .limit(1);

    const [managerEmployee] = await db
      .select()
      .from(schema.employees)
      .where(
        and(eq(schema.employees.tenantId, tenant.id), eq(schema.employees.employeeCode, "EMP002")),
      )
      .limit(1);

    const leaveTypes = await db
      .select()
      .from(schema.leaveTypes)
      .where(eq(schema.leaveTypes.tenantId, tenant.id));
    const leaveYear = new Date().getUTCFullYear();

    const passwordHash = await hashPassword(DEMO_PASSWORD);
    const results: Array<{ account: DemoAccount; employeeId: string }> = [];

    for (const account of ACCOUNTS) {
      const [existing] = await db
        .select()
        .from(schema.users)
        .where(and(eq(schema.users.tenantId, tenant.id), eq(schema.users.email, account.email)))
        .limit(1);

      let userId: string;
      if (existing) {
        userId = existing.id;
        // Keep the shared demo password working on every demo account.
        await db
          .update(schema.users)
          .set({ passwordHash, status: "active", inviteCodeHash: null, inviteExpiresAt: null })
          .where(eq(schema.users.id, userId));
      } else {
        const [created] = await db
          .insert(schema.users)
          .values({ tenantId: tenant.id, email: account.email, passwordHash, status: "active" })
          .returning();
        userId = created.id;
      }

      for (const role of account.roles) {
        await db.insert(schema.userRoles).values({ userId, role }).onConflictDoNothing();
      }

      let [employee] = await db
        .select()
        .from(schema.employees)
        .where(and(eq(schema.employees.tenantId, tenant.id), eq(schema.employees.userId, userId)))
        .limit(1);
      if (!employee) {
        [employee] = await db
          .insert(schema.employees)
          .values({
            tenantId: tenant.id,
            userId,
            employeeCode: account.code,
            fullName: account.fullName,
            siteId: site?.id ?? null,
            managerId: managerEmployee && account.code !== "EMP002" ? managerEmployee.id : null,
          })
          .returning();
      } else if (!employee.siteId || !employee.managerId) {
        await db
          .update(schema.employees)
          .set({
            siteId: employee.siteId ?? site?.id ?? null,
            managerId:
              employee.managerId ??
              (account.code === "EMP002" ? null : (managerEmployee?.id ?? null)),
          })
          .where(eq(schema.employees.id, employee.id));
      }

      for (const type of leaveTypes) {
        await db
          .insert(schema.leaveBalances)
          .values({
            tenantId: tenant.id,
            employeeId: employee.id,
            leaveTypeId: type.id,
            year: leaveYear,
            entitledDays: type.annualQuotaDays,
          })
          .onConflictDoNothing();
      }

      if (generalShift) {
        const [assignment] = await db
          .select({ id: schema.shiftAssignments.id })
          .from(schema.shiftAssignments)
          .where(
            and(
              eq(schema.shiftAssignments.tenantId, tenant.id),
              eq(schema.shiftAssignments.employeeId, employee.id),
              eq(schema.shiftAssignments.shiftId, generalShift.id),
            ),
          )
          .limit(1);
        if (!assignment) {
          await db.insert(schema.shiftAssignments).values({
            tenantId: tenant.id,
            employeeId: employee.id,
            shiftId: generalShift.id,
            effectiveFrom: "2020-01-01",
          });
        }
      }

      if (["EMP001", "EMP002", "EMP003", "EMP004", "EMP005"].includes(account.code)) {
        const basic =
          account.code === "EMP001"
            ? "60000.00"
            : account.code === "EMP003"
              ? "30000.00"
              : "40000.00";
        const hra =
          account.code === "EMP001"
            ? "30000.00"
            : account.code === "EMP003"
              ? "15000.00"
              : "20000.00";
        const special = account.code === "EMP003" ? "5000.00" : "15000.00";
        await db
          .insert(schema.salaryStructures)
          .values({
            tenantId: tenant.id,
            employeeId: employee.id,
            effectiveFrom: "2020-01-01",
            basicMonthly: basic,
            hraMonthly: hra,
            specialAllowanceMonthly: special,
            otherAllowanceMonthly: "0.00",
            pfApplicable: true,
            pfWageCap: true,
            esiApplicable: true,
            ptApplicable: true,
            bankAccountNumber: `501000000${account.code.slice(-3)}`,
            bankIfsc: "HDFC0000123",
            bankName: "HDFC Bank",
          })
          .onConflictDoNothing();
      }

      results.push({ account, employeeId: employee.id });
    }

    // Verify each login against the running API so credentials are proven.
    console.log("\nDemo accounts (tenant: demo)\n");
    console.log(`${"ROLE".padEnd(20)} ${"EMAIL".padEnd(24)} ${"CODE".padEnd(8)} LOGIN`);
    console.log(`${"-".repeat(20)} ${"-".repeat(24)} ${"-".repeat(8)} ${"-".repeat(5)}`);
    let failures = 0;
    for (const { account } of results) {
      let login = "FAIL";
      try {
        const response = await fetch(`${API_URL}/auth/login`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            email: account.email,
            password: DEMO_PASSWORD,
            tenantSlug: TENANT_SLUG,
          }),
        });
        if (response.ok) {
          const body = (await response.json()) as { accessToken?: string };
          login = body.accessToken ? "OK" : "FAIL";
        } else {
          login = `HTTP ${response.status}`;
        }
      } catch {
        login = "API down";
      }
      if (login !== "OK") failures += 1;
      console.log(
        `${account.label.padEnd(20)} ${account.email.padEnd(24)} ${account.code.padEnd(8)} ${login}`,
      );
    }

    console.log(`\nPassword for every account: ${DEMO_PASSWORD}`);
    console.log(
      `Roles stored: ${ACCOUNTS.map((a) => `${a.code}=${a.roles.join("+")}`).join(", ")}`,
    );
    if (failures > 0) {
      console.log(`\n${failures} account(s) could not log in — is the API running at ${API_URL}?`);
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error("Demo user provisioning failed:", error);
  process.exitCode = 1;
});
