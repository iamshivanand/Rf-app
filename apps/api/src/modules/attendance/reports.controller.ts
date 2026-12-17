import { Controller, Get, Header, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from "@nestjs/swagger";
import { Permission } from "@rfapp/policy";
import { type AttendanceRegisterView, Uuid } from "@rfapp/shared";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { AuthContext } from "../../security/auth-context.js";
import { CurrentAuth, RequirePermission } from "../../security/decorators.js";
import { CommandCenterService } from "./command-center.service.js";

const RegisterQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD"),
  siteId: Uuid.optional(),
});

type RegisterQueryInput = z.infer<typeof RegisterQuery>;

const CSV_COLUMNS: ReadonlyArray<keyof RegisterCsvRow | "date"> = [
  "date",
  "employeeCode",
  "employeeName",
  "siteName",
  "shiftName",
  "status",
  "firstIn",
  "lastOut",
  "workedMinutes",
  "lateMinutes",
  "earlyExitMinutes",
  "overtimeMinutes",
  "leaveDays",
  "holidayName",
];

interface RegisterCsvRow {
  date: string;
  employeeCode: string;
  employeeName: string;
  siteName: string | null;
  shiftName: string | null;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  earlyExitMinutes: number;
  overtimeMinutes: number;
  leaveDays: number;
  holidayName: string | null;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(view: AttendanceRegisterView): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const row of view.rows) {
    lines.push(CSV_COLUMNS.map((column) => csvCell(row[column])).join(","));
  }
  // BOM so Excel opens UTF-8 names correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/**
 * Statutory exports: a neutral, generic attendance/muster register.
 *
 * The register is deliberately not state-specific: one row per employee per
 * day with the columns a labour inspector or payroll provider needs. JSON for
 * integrations, CSV for spreadsheets, both computed from the same daily
 * status engine as the command center.
 */
@ApiTags("reports")
@ApiBearerAuth()
@Controller("attendance/register")
export class ReportsController {
  constructor(private readonly commandCenter: CommandCenterService) {}

  @Get()
  @RequirePermission(Permission.REPORT_READ)
  @ApiOperation({
    summary: "Attendance register (JSON) between two dates, one row per employee per day.",
    description:
      "A generic statutory register: date, employee, site, shift, status, in/out, worked minutes, " +
      "late/early/OT flags, leave days and holidays. Range is capped at 62 days. Scope follows " +
      "your role (hr_exec is site-scoped).",
  })
  async register(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(RegisterQuery)) query: RegisterQueryInput,
  ): Promise<AttendanceRegisterView> {
    return this.commandCenter.register(auth, query.from, query.to, query.siteId);
  }

  @Get("csv")
  @RequirePermission(Permission.REPORT_READ)
  @ApiProduces("text/csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  @ApiOperation({
    summary: "Attendance register as CSV (Excel-friendly, UTF-8 BOM).",
  })
  async registerCsv(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodPipe(RegisterQuery)) query: RegisterQueryInput,
  ) {
    const view = await this.commandCenter.register(auth, query.from, query.to, query.siteId);
    return toCsv(view);
  }
}
