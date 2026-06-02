// South African (SARS) tax constants and pure calculation helpers.
// Figures: 2025/2026 tax year (1 March 2025 – 28 February 2026).
// Update this single object when SARS publishes new tables.

export type AgeGroup = "under65" | "65to74" | "75plus";

export type Bracket = { upTo: number; base: number; rate: number; from: number };

export const SA_TAX_YEAR = {
  label: "2025/2026",
  // Annual taxable-income brackets
  brackets: [
    { from: 0,         upTo: 237_100,    base: 0,        rate: 0.18 },
    { from: 237_100,   upTo: 370_500,    base: 42_678,   rate: 0.26 },
    { from: 370_500,   upTo: 512_800,    base: 77_362,   rate: 0.31 },
    { from: 512_800,   upTo: 673_000,    base: 121_475,  rate: 0.36 },
    { from: 673_000,   upTo: 857_900,    base: 179_147,  rate: 0.39 },
    { from: 857_900,   upTo: 1_817_000,  base: 251_258,  rate: 0.41 },
    { from: 1_817_000, upTo: Infinity,   base: 644_489,  rate: 0.45 },
  ] as Bracket[],
  rebates: { primary: 17_235, secondary: 9_444, tertiary: 3_145 },
  thresholds: { under65: 95_750, age65to74: 148_217, age75plus: 165_689 },
  // Medical Scheme Fees Tax Credit (per month)
  medicalCredit: { mainAndFirst: 364, eachAdditional: 246 },
  // Limits
  tfsaAnnual: 36_000,
  tfsaLifetime: 500_000,
  raPercent: 0.275,
  raAnnualCap: 350_000,
  donationsCapPercent: 0.10, // Section 18A: 10% of taxable income
  cgt: { annualExclusion: 40_000, inclusionRate: 0.40 },
};

export function calcIncomeTaxBeforeRebates(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0;
  const b = SA_TAX_YEAR.brackets.find(b => taxableIncome <= b.upTo)!;
  return b.base + (taxableIncome - b.from) * b.rate;
}

export function rebateFor(age: AgeGroup): number {
  const r = SA_TAX_YEAR.rebates;
  if (age === "75plus") return r.primary + r.secondary + r.tertiary;
  if (age === "65to74") return r.primary + r.secondary;
  return r.primary;
}

export function medicalCreditAnnual(members: number): number {
  if (members <= 0) return 0;
  const { mainAndFirst, eachAdditional } = SA_TAX_YEAR.medicalCredit;
  const monthly =
    members === 1
      ? mainAndFirst
      : mainAndFirst * 2 + (members - 2) * eachAdditional;
  return monthly * 12;
}

export function marginalRate(taxableIncome: number): number {
  if (taxableIncome <= 0) return 0;
  return SA_TAX_YEAR.brackets.find(b => taxableIncome <= b.upTo)!.rate;
}

export type TaxBreakdown = {
  taxableIncome: number;
  taxBeforeRebates: number;
  rebate: number;
  medicalCredit: number;
  netTax: number;
  takeHomeAnnual: number;
  takeHomeMonthly: number;
  effectiveRate: number;
  marginal: number;
  perBracket: { bracket: Bracket; taxedInBracket: number; taxFromBracket: number }[];
};

export function calcTax(opts: {
  grossAnnualIncome: number;
  age: AgeGroup;
  monthlyRA?: number;
  medicalMembers?: number;
  otherDeductions?: number;
}): TaxBreakdown {
  const gross = Math.max(0, opts.grossAnnualIncome);
  const raAnnualRaw = Math.max(0, (opts.monthlyRA ?? 0) * 12);
  const raDeductible = Math.min(
    raAnnualRaw,
    gross * SA_TAX_YEAR.raPercent,
    SA_TAX_YEAR.raAnnualCap,
  );
  const other = Math.max(0, opts.otherDeductions ?? 0);
  const taxableIncome = Math.max(0, gross - raDeductible - other);

  const taxBeforeRebates = calcIncomeTaxBeforeRebates(taxableIncome);
  const rebate = rebateFor(opts.age);
  const medicalCredit = medicalCreditAnnual(opts.medicalMembers ?? 0);
  const netTax = Math.max(0, taxBeforeRebates - rebate - medicalCredit);
  const takeHomeAnnual = gross - netTax - raAnnualRaw; // RA leaves the pocket either way
  const takeHomeMonthly = takeHomeAnnual / 12;

  const perBracket = SA_TAX_YEAR.brackets.map(b => {
    if (taxableIncome <= b.from) return { bracket: b, taxedInBracket: 0, taxFromBracket: 0 };
    const top = Math.min(taxableIncome, b.upTo);
    const taxedInBracket = top - b.from;
    return { bracket: b, taxedInBracket, taxFromBracket: taxedInBracket * b.rate };
  });

  return {
    taxableIncome,
    taxBeforeRebates,
    rebate,
    medicalCredit,
    netTax,
    takeHomeAnnual,
    takeHomeMonthly,
    effectiveRate: gross > 0 ? netTax / gross : 0,
    marginal: marginalRate(taxableIncome),
    perBracket,
  };
}

export function raLimitFor(grossAnnualIncome: number): number {
  return Math.min(grossAnnualIncome * SA_TAX_YEAR.raPercent, SA_TAX_YEAR.raAnnualCap);
}

// Current SA tax year (1 March → end Feb)
export function currentTaxYearRange(today = new Date()): { start: Date; end: Date; label: string } {
  const y = today.getFullYear();
  const startYear = today.getMonth() >= 2 ? y : y - 1; // months 0-indexed; March = 2
  const start = new Date(startYear, 2, 1);
  const end = new Date(startYear + 1, 1, 28); // Feb 28/29 close enough for filtering
  end.setHours(23, 59, 59, 999);
  return { start, end, label: `${startYear}/${(startYear + 1).toString().slice(2)}` };
}
