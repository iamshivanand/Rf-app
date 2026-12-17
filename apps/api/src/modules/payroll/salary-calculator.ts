export interface SalaryStructureInput {
  basicMonthly: number;
  hraMonthly: number;
  specialAllowanceMonthly: number;
  otherAllowanceMonthly: number;
  pfApplicable: boolean;
  pfWageCap: boolean;
  esiApplicable: boolean;
  ptApplicable: boolean;
  tdsMonthlyOverride: number | null;
  overtimeHourlyRate: number | null;
}

export interface AttendanceSummaryForPay {
  calendarDays: number;
  workingDays: number;
  payableDays: number;
  lopDays: number;
  overtimeMinutes: number;
}

export interface MonetaryPayrollBreakdown {
  hasSalaryStructure: boolean;
  grossEarnings: number;
  basicEarned: number;
  hraEarned: number;
  allowancesEarned: number;
  overtimePay: number;
  lopDeduction: number;
  pfEmployee: number;
  pfEmployer: number;
  esiEmployee: number;
  esiEmployer: number;
  professionalTax: number;
  tds: number;
  totalDeductions: number;
  netPay: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Estimates monthly TDS under India New Tax Regime (FY 2025-26):
 * - ₹75,000 standard deduction
 * - Section 87A full rebate when taxable income <= ₹12,00,000
 * - 4% Health & Education Cess on tax
 */
export function estimateMonthlyNewRegimeTds(monthlyGross: number): number {
  const annualGross = monthlyGross * 12;
  const taxable = Math.max(0, annualGross - 75_000);
  if (taxable <= 1_200_000) return 0;

  let tax = 0;
  const slabs: Array<[number, number, number]> = [
    [400_000, 800_000, 0.05],
    [800_000, 1_200_000, 0.1],
    [1_200_000, 1_600_000, 0.15],
    [1_600_000, 2_000_000, 0.2],
    [2_000_000, 2_400_000, 0.25],
    [2_400_000, Number.POSITIVE_INFINITY, 0.3],
  ];
  for (const [low, high, rate] of slabs) {
    if (taxable > low) {
      tax += (Math.min(taxable, high) - low) * rate;
    }
  }
  const annualTaxWithCess = tax * 1.04;
  return round2(annualTaxWithCess / 12);
}

export function computeEmployeePayrollMoney(
  structure: SalaryStructureInput | null | undefined,
  attendance: AttendanceSummaryForPay,
): MonetaryPayrollBreakdown {
  if (!structure) {
    return {
      hasSalaryStructure: false,
      grossEarnings: 0,
      basicEarned: 0,
      hraEarned: 0,
      allowancesEarned: 0,
      overtimePay: 0,
      lopDeduction: 0,
      pfEmployee: 0,
      pfEmployer: 0,
      esiEmployee: 0,
      esiEmployer: 0,
      professionalTax: 0,
      tds: 0,
      totalDeductions: 0,
      netPay: 0,
    };
  }

  const fixedMonthlyGross =
    structure.basicMonthly +
    structure.hraMonthly +
    structure.specialAllowanceMonthly +
    structure.otherAllowanceMonthly;

  const denom = Math.max(1, attendance.workingDays || attendance.calendarDays);
  const lopFraction = Math.min(1, Math.max(0, attendance.lopDays / denom));
  const payFactor = Math.max(0, 1 - lopFraction);

  const basicEarned = round2(structure.basicMonthly * payFactor);
  const hraEarned = round2(structure.hraMonthly * payFactor);
  const allowancesEarned = round2(
    (structure.specialAllowanceMonthly + structure.otherAllowanceMonthly) * payFactor,
  );
  const grossEarnings = round2(basicEarned + hraEarned + allowancesEarned);
  const lopDeduction = round2(Math.max(0, fixedMonthlyGross - grossEarnings));

  const hourlyRate =
    structure.overtimeHourlyRate !== null
      ? structure.overtimeHourlyRate
      : (structure.basicMonthly / (26 * 8)) * 2;
  const overtimePay = round2((Math.max(0, attendance.overtimeMinutes) / 60) * hourlyRate);

  const pfWage = structure.pfWageCap ? Math.min(basicEarned, 15_000) : basicEarned;
  const pfEmployee = structure.pfApplicable ? round2(pfWage * 0.12) : 0;
  const pfEmployer = structure.pfApplicable ? round2(pfWage * 0.12) : 0;

  const esiEligible =
    structure.esiApplicable && fixedMonthlyGross > 0 && fixedMonthlyGross <= 21_000;
  const esiBase = grossEarnings + overtimePay;
  const esiEmployee = esiEligible ? Math.ceil(esiBase * 0.0075) : 0;
  const esiEmployer = esiEligible ? Math.ceil(esiBase * 0.0325) : 0;

  const professionalTax = structure.ptApplicable && grossEarnings >= 15_000 ? 200 : 0;
  const tds =
    structure.tdsMonthlyOverride !== null
      ? round2(structure.tdsMonthlyOverride)
      : estimateMonthlyNewRegimeTds(grossEarnings + overtimePay);

  const totalDeductions = round2(pfEmployee + esiEmployee + professionalTax + tds);
  const netPay = Math.max(0, round2(grossEarnings + overtimePay - totalDeductions));

  return {
    hasSalaryStructure: true,
    grossEarnings,
    basicEarned,
    hraEarned,
    allowancesEarned,
    overtimePay,
    lopDeduction,
    pfEmployee,
    pfEmployer,
    esiEmployee,
    esiEmployer,
    professionalTax,
    tds,
    totalDeductions,
    netPay,
  };
}
