import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Receipt, Sparkles, Info, TrendingDown, GraduationCap } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useUserCurrency } from "@/hooks/use-currency";
import { ownedAccountIds, isOwnedForAggregation } from "@/lib/finance";
import {
  SA_TAX_YEAR,
  calcTax,
  raLimitFor,
  currentTaxYearRange,
  type AgeGroup,
} from "@/lib/tax";

export const Route = createFileRoute("/_authenticated/tax")({
  component: TaxPage,
  head: () => ({
    meta: [
      { title: "Tax — Smart Money" },
      { name: "description", content: "Calculate your South African income tax, see how to reduce it legally, and spot personalized savings." },
    ],
  }),
});

function TaxPage() {
  const { user } = useAuth();
  const { format } = useUserCurrency();

  // ---------- Calculator state ----------
  const [grossMonthly, setGrossMonthly] = useState(30000);
  const [age, setAge] = useState<AgeGroup>("under65");
  const [monthlyRA, setMonthlyRA] = useState(0);
  const [medicalMembers, setMedicalMembers] = useState(0);

  const gross = grossMonthly * 12;
  const result = useMemo(
    () =>
      calcTax({
        grossAnnualIncome: gross,
        age,
        monthlyRA,
        medicalMembers,
      }),
    [gross, age, monthlyRA, medicalMembers],
  );
  const noRA = useMemo(
    () => calcTax({ grossAnnualIncome: gross, age, monthlyRA: 0, medicalMembers }),
    [gross, age, medicalMembers],
  );
  const raSaving = noRA.netTax - result.netTax;

  // ---------- Tax-year data ----------
  const { start, end, label: yearLabel } = currentTaxYearRange();
  const { data: txAgg } = useQuery({
    queryKey: ["tax-tx-agg", user?.id, yearLabel],
    enabled: !!user,
    queryFn: async () => {
      const [{ data, error }, { data: accounts, error: accErr }] = await Promise.all([
        supabase
          .from("transactions")
          .select("amount,type,description,occurred_on,account_id,categories:category_id(name)")
          .gte("occurred_on", start.toISOString().slice(0, 10))
          .lte("occurred_on", end.toISOString().slice(0, 10)),
        supabase.from("accounts").select("id,user_id"),
      ]);
      if (error) throw error;
      if (accErr) throw accErr;
      // Sharing means a shared account's transactions could otherwise sneak
      // into this user's tax deduction estimate — scope to owned accounts
      // (or no account at all) only. See ownedAccountIds() in lib/finance.ts.
      const owned = ownedAccountIds(accounts ?? [], user?.id);
      let donations = 0, medical = 0, ra = 0, tfsa = 0;
      for (const t of data ?? []) {
        if (!isOwnedForAggregation(t, owned)) continue;
        const amt = Number(t.amount);
        if (t.type !== "expense") continue;
        const name = ((t.categories as any)?.name ?? "").toLowerCase();
        const desc = (t.description ?? "").toLowerCase();
        if (name.includes("donat") || desc.includes("donat")) donations += amt;
        if (name === "medical" || name.includes("medical") || desc.includes("medical")) medical += amt;
        if (desc.includes("retirement") || desc.includes("ra contribution") || name.includes("retirement")) ra += amt;
        if (desc.includes("tfsa") || desc.includes("tax-free") || name.includes("tfsa")) tfsa += amt;
      }
      return { donations, medical, ra, tfsa };
    },
  });

  const tfsaContrib = txAgg?.tfsa ?? 0;
  const raContrib = txAgg?.ra ?? 0;
  const donations = txAgg?.donations ?? 0;
  const donationsCap = result.taxableIncome * SA_TAX_YEAR.donationsCapPercent;
  const raCap = raLimitFor(gross);

  // ---------- Personalized tips ----------
  const tips: string[] = [];
  if (tfsaContrib < SA_TAX_YEAR.tfsaAnnual * 0.25) {
    const room = SA_TAX_YEAR.tfsaAnnual - tfsaContrib;
    tips.push(
      `You've used only ${format(tfsaContrib)} of your ${format(SA_TAX_YEAR.tfsaAnnual)} TFSA allowance. You can still add ${format(room)} this tax year — all growth and withdrawals are tax-free.`,
    );
  }
  if (raContrib < raCap * 0.5 && gross > 0) {
    const room = raCap - raContrib;
    const marginalSave = room * result.marginal;
    tips.push(
      `Your RA contributions (${format(raContrib)}) are well below your ${format(raCap)} deductible limit. Adding ${format(room)} could reduce your tax by up to ${format(marginalSave)} at your ${(result.marginal * 100).toFixed(0)}% marginal rate.`,
    );
  }
  if (donations > 0 && donations <= donationsCap) {
    tips.push(
      `You've made ${format(donations)} in donations. If they're to a registered PBO with a Section 18A certificate, they're fully deductible (up to ${format(donationsCap)} this year).`,
    );
  } else if (donations > donationsCap && donationsCap > 0) {
    tips.push(
      `You've donated more than your 10% deduction cap (${format(donationsCap)}). The excess can be rolled over to next year — keep those Section 18A certificates.`,
    );
  }
  if (medicalMembers === 0 && (txAgg?.medical ?? 0) > 0) {
    tips.push(
      `Detected medical expenses but no medical-aid members set in the calculator above. Add them to see your Medical Scheme Fees Tax Credit (worth ${format(SA_TAX_YEAR.medicalCredit.mainAndFirst * 12)}/yr for the main member alone).`,
    );
  }
  if (tips.length === 0) {
    tips.push("Nice — your major tax-saving levers look reasonable. Read the guide below for ideas you might've missed.");
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold flex items-center gap-2">
            <Receipt className="h-7 w-7 text-primary" /> Tax
          </h1>
          <p className="text-sm text-muted-foreground">
            South Africa · SARS {SA_TAX_YEAR.label} tax tables · Educational only — not tax advice.
          </p>
        </div>
        <div className="rounded-md border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          Tax year: <span className="font-semibold text-foreground">{yearLabel}</span> (1 Mar – 28 Feb)
        </div>
      </div>

      {/* 1. CALCULATOR */}
      <Card>
        <CardHeader>
          <CardTitle className="font-serif flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" /> Income tax calculator
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Monthly gross income (before tax)</Label>
              <Input
                type="number"
                min={0}
                value={grossMonthly}
                onChange={e => setGrossMonthly(Number(e.target.value) || 0)}
              />
              <p className="text-xs text-muted-foreground">Annual: {format(gross)}</p>
            </div>
            <div className="space-y-2">
              <Label>Age group</Label>
              <Select value={age} onValueChange={v => setAge(v as AgeGroup)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="under65">Under 65</SelectItem>
                  <SelectItem value="65to74">65 – 74</SelectItem>
                  <SelectItem value="75plus">75 and over</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Monthly RA / pension</Label>
                <Input
                  type="number"
                  min={0}
                  value={monthlyRA}
                  onChange={e => setMonthlyRA(Number(e.target.value) || 0)}
                />
              </div>
              <div className="space-y-2">
                <Label>Medical-aid members</Label>
                <Input
                  type="number"
                  min={0}
                  value={medicalMembers}
                  onChange={e => setMedicalMembers(Number(e.target.value) || 0)}
                />
              </div>
            </div>
            {raSaving > 0 && (
              <div className="rounded-md border border-[color:var(--success)]/30 bg-[color:var(--success)]/10 p-3 text-sm">
                <span className="font-semibold text-[color:var(--success)]">You save {format(raSaving)} in tax this year</span>
                <span className="text-muted-foreground"> by contributing {format(monthlyRA * 12)} to an RA vs. nothing.</span>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Take-home (monthly)" value={format(result.takeHomeMonthly)} highlight />
              <Stat label="Take-home (annual)" value={format(result.takeHomeAnnual)} />
              <Stat label="Tax payable (year)" value={format(result.netTax)} />
              <Stat label="Effective rate" value={`${(result.effectiveRate * 100).toFixed(1)}%`} />
              <Stat label="Marginal rate" value={`${(result.marginal * 100).toFixed(0)}%`} />
              <Stat label="Rebates + credits" value={format(result.rebate + result.medicalCredit)} />
            </div>
            <div className="space-y-2">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Bracket-by-bracket</p>
              <BracketBar result={result} format={format} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. TAX-YEAR DASHBOARD */}
      <Card>
        <CardHeader>
          <CardTitle className="font-serif">Your {yearLabel} tax-year so far</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <ProgressStat
            label="TFSA contributed"
            current={tfsaContrib}
            max={SA_TAX_YEAR.tfsaAnnual}
            help={`Limit ${format(SA_TAX_YEAR.tfsaAnnual)}/yr · ${format(SA_TAX_YEAR.tfsaLifetime)} lifetime`}
            format={format}
          />
          <ProgressStat
            label="RA / pension"
            current={raContrib}
            max={raCap}
            help={`Lesser of 27.5% of income or ${format(SA_TAX_YEAR.raAnnualCap)}`}
            format={format}
          />
          <ProgressStat
            label="Section 18A donations"
            current={donations}
            max={Math.max(1, donationsCap)}
            help="Up to 10% of taxable income"
            format={format}
          />
          <p className="text-xs text-muted-foreground sm:col-span-3">
            We look at categories &amp; descriptions containing "tfsa", "retirement"/"ra contribution", "donation", and "medical".
            Tag your transactions accordingly to improve accuracy.
          </p>
        </CardContent>
      </Card>

      {/* 3. PERSONALIZED TIPS */}
      <Card>
        <CardHeader>
          <CardTitle className="font-serif flex items-center gap-2">
            <TrendingDown className="h-5 w-5 text-primary" /> Personalized tips
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {tips.map((t, i) => (
              <li key={i} className="flex gap-3 rounded-md border border-border bg-muted/30 p-3 text-sm">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {/* 4. EDUCATIONAL GUIDE */}
      <Card>
        <CardHeader>
          <CardTitle className="font-serif flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-primary" /> How to legally reduce your tax
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Accordion type="multiple" className="w-full">
            {GUIDE.map(item => (
              <AccordionItem key={item.id} value={item.id}>
                <AccordionTrigger className="text-left font-medium">{item.title}</AccordionTrigger>
                <AccordionContent className="space-y-3 text-sm text-muted-foreground">
                  <p><span className="font-semibold text-foreground">What it is — </span>{item.what}</p>
                  <p><span className="font-semibold text-foreground">How much it saves — </span>{item.saves}</p>
                  <p><span className="font-semibold text-foreground">How to claim — </span>{item.how}</p>
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </CardContent>
      </Card>

      {/* 5. GLOSSARY + DISCLAIMER */}
      <Card>
        <CardHeader>
          <CardTitle className="font-serif">Glossary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {GLOSSARY.map(g => (
              <div key={g.term} className="rounded-md border border-border bg-muted/30 p-3">
                <p className="font-semibold text-sm">{g.term}</p>
                <p className="text-xs text-muted-foreground mt-1">{g.def}</p>
              </div>
            ))}
          </div>
          <div className="flex gap-2 rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <Info className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Educational only — not tax advice. Figures use the SARS {SA_TAX_YEAR.label} tax tables. Your actual liability
              depends on your full circumstances. Confirm with a registered tax practitioner before acting.
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-md border p-3 ${highlight ? "border-primary/40 bg-primary/5" : "border-border bg-muted/30"}`}>
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 font-serif text-xl font-semibold tabular-nums ${highlight ? "text-primary" : ""}`}>{value}</p>
    </div>
  );
}

function ProgressStat({
  label, current, max, help, format,
}: { label: string; current: number; max: number; help: string; format: (n: number) => string }) {
  const pct = max > 0 ? Math.min(100, (current / max) * 100) : 0;
  return (
    <div className="rounded-md border border-border bg-muted/30 p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-2 font-serif text-2xl font-semibold tabular-nums">{format(current)}</p>
      <p className="text-xs text-muted-foreground">of {format(max)}</p>
      <Progress value={pct} className="mt-3 h-2" />
      <p className="mt-2 text-xs text-muted-foreground">{help}</p>
    </div>
  );
}

function BracketBar({
  result, format,
}: { result: ReturnType<typeof calcTax>; format: (n: number) => string }) {
  const totalTaxed = result.perBracket.reduce((s, p) => s + p.taxedInBracket, 0) || 1;
  return (
    <div className="space-y-2">
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
        {result.perBracket.map((p, i) => {
          if (p.taxedInBracket <= 0) return null;
          const w = (p.taxedInBracket / totalTaxed) * 100;
          const hue = 200 - p.bracket.rate * 250; // teal → red as rate rises
          return (
            <div
              key={i}
              style={{ width: `${w}%`, backgroundColor: `oklch(70% 0.13 ${hue})` }}
              title={`${(p.bracket.rate * 100).toFixed(0)}% bracket — ${format(p.taxFromBracket)}`}
            />
          );
        })}
      </div>
      <div className="space-y-1 text-xs">
        {result.perBracket
          .filter(p => p.taxedInBracket > 0)
          .map((p, i) => (
            <div key={i} className="flex justify-between text-muted-foreground tabular-nums">
              <span>{(p.bracket.rate * 100).toFixed(0)}% on next {format(p.taxedInBracket)}</span>
              <span>= {format(p.taxFromBracket)}</span>
            </div>
          ))}
      </div>
    </div>
  );
}

const GUIDE = [
  {
    id: "ra",
    title: "Retirement annuity (RA) / pension contributions",
    what: "Money you save for retirement in a SARS-recognised fund. Contributions reduce your taxable income.",
    saves: "Deductible up to 27.5% of the greater of your remuneration or taxable income, capped at R350 000/year. At a 31% marginal rate, R3 000/month into an RA saves ~R11 160/year in tax.",
    how: "Set up a debit order to a reputable RA provider. You'll get an annual tax certificate (IT3(f)) — SARS pre-populates this on your ITR12.",
  },
  {
    id: "tfsa",
    title: "Tax-free savings account (TFSA)",
    what: "An investment account where all growth, dividends, interest, and withdrawals are 100% tax-free.",
    saves: "No tax on returns ever. Limits: R36 000/year and R500 000 lifetime. Maxing it from age 22 can be worth hundreds of thousands in saved CGT and dividends tax over a lifetime. Penalty if you exceed limits: 40% on the excess — don't.",
    how: "Open with any major bank or low-cost provider (look for total fees under ~0.5%). Withdrawals don't restore your limit, so treat it as long-term.",
  },
  {
    id: "donations",
    title: "Section 18A donations",
    what: "Donations to approved Public Benefit Organisations (PBOs) are tax-deductible.",
    saves: "Deductible up to 10% of taxable income. Excess rolls over to the next tax year. At a 31% rate, R5 000 donated saves R1 550 in tax.",
    how: "Ask the charity for a Section 18A certificate (not just a receipt). Keep it for 5 years. Claim under code 4011 on your ITR12.",
  },
  {
    id: "medical",
    title: "Medical Scheme Fees Tax Credit (MTC)",
    what: "A credit (not a deduction) for belonging to a registered medical aid.",
    saves: `R${SA_TAX_YEAR.medicalCredit.mainAndFirst}/month for you and your first dependant each, R${SA_TAX_YEAR.medicalCredit.eachAdditional}/month for each additional dependant. That's R8 736/year for a couple.`,
    how: "Automatic via PAYE if your medical aid is on your payslip. Otherwise claim on your ITR12 — your scheme issues an annual tax certificate.",
  },
  {
    id: "home-office",
    title: "Home-office expenses (if you WFH)",
    what: "If you work from home regularly and have a dedicated space, you can deduct a portion of rent, electricity, internet, and rates.",
    saves: "Depends on the % of your home used for work and your income. SARS is strict — they may treat selling the home as a CGT event for the work portion.",
    how: "Measure your home-office area, keep utility bills, and apportion. Claim under 'Other deductions' on your ITR12. Get an accountant for your first claim.",
  },
  {
    id: "travel",
    title: "Travel allowance / logbook",
    what: "If your employer pays you a travel allowance, keep a logbook to claim business mileage as a deduction.",
    saves: "Up to 80% of the allowance is taxed as income unless you prove the business portion with a logbook. A proper logbook can recover thousands.",
    how: "Record opening/closing odometer readings, date, destination, and km for every business trip. SARS has a free logbook template.",
  },
  {
    id: "cgt",
    title: "Capital gains tax — annual exclusion & primary residence",
    what: "When you sell an investment for a profit, 40% of the gain is added to your taxable income.",
    saves: `First R${SA_TAX_YEAR.cgt.annualExclusion.toLocaleString()} of capital gains each year is excluded. The first R2 million of profit on your primary residence is excluded too. Spreading sales across tax years uses the exclusion twice.`,
    how: "Track cost basis carefully. Brokers issue an IT3(c) summary annually. Plan disposals around the tax-year boundary (1 March).",
  },
];

const GLOSSARY = [
  { term: "Taxable income", def: "Your income after pension/RA contributions and other deductions are subtracted. This is what the brackets are applied to." },
  { term: "Marginal rate", def: "The tax rate on your next rand earned — your highest bracket." },
  { term: "Effective rate", def: "Total tax ÷ total income. Always lower than your marginal rate because of brackets and rebates." },
  { term: "Rebate", def: "A flat amount subtracted from your calculated tax. Everyone gets the primary rebate." },
  { term: "PAYE", def: "Pay-As-You-Earn. The tax your employer withholds from your salary every month." },
  { term: "IRP5", def: "The certificate your employer issues each year showing your income and PAYE for the tax year." },
  { term: "ITR12", def: "The annual income tax return form individuals file with SARS (usually July–October on eFiling)." },
  { term: "Provisional taxpayer", def: "If you have significant non-salary income (freelance, rental, investments), you file twice a year." },
  { term: "CGT", def: "Capital Gains Tax. 40% of your profit on selling an asset is added to your taxable income." },
];
