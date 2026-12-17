export interface PayslipPdfInput {
  tenantName: string;
  month: string;
  periodStart: string;
  periodEnd: string;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  pan: string | null;
  uan: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  daysPresent: number;
  daysLeave: number;
  payableDays: number;
  lopDays: number;
  overtimeMinutes: number;
  basicEarned: number;
  hraEarned: number;
  allowancesEarned: number;
  overtimePay: number;
  grossEarnings: number;
  lopDeduction: number;
  pfEmployee: number;
  pfEmployer: number;
  esiEmployee: number;
  esiEmployer: number;
  professionalTax: number;
  tds: number;
  totalDeductions: number;
  netPay: number;
  lockedAt: string | null;
}

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7e]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function fmtInr(amount: number): string {
  return `INR ${amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function maskTail(value: string | null, keep = 4): string {
  if (!value || value.length <= keep) return value ?? "-";
  return `${"X".repeat(Math.max(2, value.length - keep))}${value.slice(-keep)}`;
}

/**
 * Generates a compact, valid PDF 1.4 payslip using standard Helvetica /
 * Helvetica-Bold Type1 fonts (zero native/external dependencies).
 */
export function generatePayslipPdf(data: PayslipPdfInput): Buffer {
  const cmds: string[] = [];
  const text = (x: number, y: number, str: string, size = 10, bold = false) => {
    cmds.push("BT");
    cmds.push(`/${bold ? "F2" : "F1"} ${size} Tf`);
    cmds.push(`1 0 0 1 ${x} ${y} Tm`);
    cmds.push(`(${pdfEscape(str)}) Tj`);
    cmds.push("ET");
  };
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    cmds.push(`${x1} ${y1} m ${x2} ${y2} l S`);
  };
  const rect = (x: number, y: number, w: number, h: number) => {
    cmds.push(`${x} ${y} ${w} ${h} re S`);
  };

  // Header
  text(48, 790, data.tenantName, 16, true);
  text(48, 770, `PAYSLIP FOR ${data.month} (${data.periodStart} to ${data.periodEnd})`, 11, true);
  line(48, 760, 547, 760);

  // Employee details box
  rect(48, 665, 499, 84);
  text(58, 732, `Employee: ${data.employeeName} (${data.employeeCode})`, 10, true);
  text(320, 732, `Department: ${data.department ?? "-"}`, 10);
  text(58, 714, `PAN: ${maskTail(data.pan, 4)}`, 9);
  text(320, 714, `UAN: ${maskTail(data.uan, 4)}`, 9);
  text(58, 696, `Bank: ${data.bankName ?? "-"} (${maskTail(data.bankAccountNumber, 4)})`, 9);
  text(320, 696, `IFSC: ${data.bankIfsc ?? "-"}`, 9);
  text(
    58,
    678,
    `Attendance: Present ${data.daysPresent}d | Leave ${data.daysLeave}d | Payable ${data.payableDays}d | LOP ${data.lopDays}d | OT ${data.overtimeMinutes}m`,
    9,
  );

  // Earnings & Deductions table
  rect(48, 430, 499, 215);
  line(297, 430, 297, 645);
  line(48, 622, 547, 622);
  text(58, 630, "EARNINGS", 10, true);
  text(210, 630, "AMOUNT", 10, true);
  text(307, 630, "DEDUCTIONS", 10, true);
  text(460, 630, "AMOUNT", 10, true);

  const earnings: Array<[string, number]> = [
    ["Basic Salary", data.basicEarned],
    ["House Rent Allowance", data.hraEarned],
    ["Special & Other Allowances", data.allowancesEarned],
    ["Overtime Pay", data.overtimePay],
  ];
  const deductions: Array<[string, number]> = [
    ["Provident Fund (EPF)", data.pfEmployee],
    ["ESI Contribution", data.esiEmployee],
    ["Professional Tax", data.professionalTax],
    ["Income Tax (TDS)", data.tds],
  ];

  let ey = 602;
  for (const [label, val] of earnings) {
    text(58, ey, label, 9);
    text(210, ey, fmtInr(val), 9);
    ey -= 22;
  }

  let dy = 602;
  for (const [label, val] of deductions) {
    text(307, dy, label, 9);
    text(460, dy, fmtInr(val), 9);
    dy -= 22;
  }

  line(48, 462, 547, 462);
  const totalEarnings = data.grossEarnings + data.overtimePay;
  text(58, 443, "Total Earnings", 10, true);
  text(210, 443, fmtInr(totalEarnings), 10, true);
  text(307, 443, "Total Deductions", 10, true);
  text(460, 443, fmtInr(data.totalDeductions), 10, true);

  // Net Pay box
  rect(48, 368, 499, 46);
  text(58, 393, `NET PAYABLE: ${fmtInr(data.netPay)}`, 13, true);
  text(58, 376, `LOP Deduction (informational): ${fmtInr(data.lopDeduction)}`, 8);

  // Employer contributions & footer
  text(
    48,
    340,
    `Employer Statutory Contributions: EPF ${fmtInr(data.pfEmployer)} | ESIC ${fmtInr(data.esiEmployer)}`,
    9,
  );
  text(
    48,
    320,
    `Locked Snapshot Timestamp: ${data.lockedAt ?? "N/A"} | System-generated payslip (RFApp).`,
    8,
  );

  const streamContent = `${cmds.join("\n")}\n`;
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}endstream\nendobj\n`,
  ];

  let body = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, "utf8"));
    body += obj;
  }
  const xrefStart = Buffer.byteLength(body, "utf8");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]!).padStart(10, "0")} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body + xref, "utf8");
}
