## Goal

Add a SARS-focused "Tax" section that helps young South Africans (a) calculate their income tax, (b) learn the legal ways to reduce it, and (c) see personalized opportunities based on their own transactions and holdings already in the app.

## Where it lives

New route: `src/routes/_authenticated/tax.tsx` → `/tax`
Add a "Tax" nav item in `src/routes/_authenticated.tsx` (using a `Receipt` or `Calculator` icon from lucide).

## Page structure (single page, sectioned)

```text
┌─────────────────────────────────────────────┐
│ 1. Income tax calculator        (interactive)│
│ 2. Your tax-year dashboard      (from data)  │
│ 3. Personalized tips            (from data)  │
│ 4. How to reduce your tax       (guide)      │
│ 5. Glossary + disclaimer                     │
└─────────────────────────────────────────────┘
```

Tone follows the "Both, side by side" choice: each card shows a concise summary (numbers/brackets/limits) with an expandable "Explain this" section underneath written in plain language with a relatable example ("R30k/month salary means…").

### 1. Income tax calculator
Inputs: annual taxable income, age group (under 65 / 65–74 / 75+), monthly RA contribution, monthly TFSA contribution, medical-aid members (main + dependants).

Output:
- Tax before rebates, age-based rebates, medical credits → net tax payable
- Take-home pay (monthly + annual)
- Effective rate vs marginal rate, with a visual bracket-by-bracket bar
- "What you save by contributing to RA/TFSA" delta vs zero contributions

All calculation logic lives in `src/lib/tax.ts` (pure functions, easy to update each tax year). Brackets/rebates/credits stored as a single `SA_TAX_YEAR` object so future updates = one file.

### 2. Your tax-year dashboard
Reads from existing tables:
- `transactions` → tally any category named "Donations" (deductible up to 10% of taxable income) and any category named "Medical" out-of-pocket
- `holdings` → flag holdings that look like a TFSA (we'll add a simple `account.type = 'tfsa'` filter via existing `account_id`; if no TFSA account exists, prompt to create one)
- `recurring_transactions` → detect monthly RA / pension contributions and project the annual total against the R350k cap and 27.5% limit

Cards show: TFSA contributed this year / R36 000, RA contributed / lesser of 27.5%·income or R350k, donations / 10% cap.

### 3. Personalized tips
A short list generated from the data above. Examples:
- "You've contributed R0 to a TFSA this tax year — using R36k/yr saves ~R7 200 in tax at the 20% bracket and grows tax-free."
- "Your RA contributions are at 12% of income. Increasing to 27.5% would save ~Rxxx more."
- "Detected R4 200 in donations — keep your Section 18A certificates; this could reduce taxable income."
Tips are simple rule-based templates, not LLM — fast and predictable.

### 4. How to reduce your tax (educational)
Static expandable cards, each ≤120 words:
- Retirement annuities (27.5% / R350k rule)
- Tax-free savings accounts (R36k/R500k, why start young)
- Section 18A donations (PBOs, 10% cap, certificate)
- Medical scheme fees tax credit
- Home-office deduction (if you WFH)
- Travel allowance / logbook basics
- Capital gains: annual R40k exclusion, primary-residence R2m

Each card: "What it is" → "How much it saves" → "How to claim" → optional link to SARS reference.

### 5. Glossary + disclaimer
Glossary chips: taxable income, marginal rate, rebate, PAYE, IRP5, ITR12, provisional taxpayer, CGT.
Visible disclaimer: "Educational only — not tax advice. Figures use the SARS [year] tax tables. Confirm with a registered tax practitioner."

## Files added/changed

- **NEW** `src/lib/tax.ts` — `SA_TAX_YEAR` constants (brackets, rebates, medical credits, TFSA/RA/donation limits) + pure functions: `calcIncomeTax`, `calcTakeHome`, `marginalRate`, `effectiveRate`, `tfsaRoom`, `raLimit`.
- **NEW** `src/routes/_authenticated/tax.tsx` — the page with the 5 sections above.
- **NEW** `src/components/tax/` — small subcomponents: `BracketBar`, `TaxYearStat`, `ExplainerCard`, `TipsList`.
- **EDIT** `src/routes/_authenticated.tsx` — add Tax nav item with appropriate icon.
- **EDIT** `src/routeTree.gen.ts` — auto-regenerates on dev (no manual edit).

No DB migration, no new dependencies, no new secrets. Uses existing transactions/holdings/recurring data via the browser Supabase client (RLS already scopes per user).

## Out of scope (v1)

- PAYE-vs-yearly reconciliation (assumes monthly PAYE = annual÷12)
- Capital gains tax calculator on the holdings table (could be v2)
- Generating ITR12-ready exports
- Other countries (code is structured so a `US_TAX_YEAR` could be added later without rewriting the calculator UI)