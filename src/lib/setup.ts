// Single source of truth for the first-run setup wizard: which answers exist,
// what each one is allowed to be, and what each one changes in the app.
// See docs/ONBOARDING.md for the behaviour table.

export type Goal = "spending" | "budget" | "savings" | "investing" | "tax";
export type PayPattern = "monthly" | "weekly" | "irregular";

export const GOALS: { value: Goal; label: string; hint: string; route: string }[] = [
  { value: "spending", label: "See where my money goes", hint: "Opens on your dashboard", route: "/dashboard" },
  { value: "budget", label: "Stick to a budget", hint: "Opens on Budgets", route: "/budgets" },
  { value: "savings", label: "Save for something", hint: "Opens on Goals", route: "/goals" },
  { value: "investing", label: "Track investments", hint: "Opens on Investments", route: "/investments" },
  { value: "tax", label: "Prepare for tax season", hint: "Opens on Tax", route: "/tax" },
];

// Country -> default currency. Currency is only applied if it is in CURRENCIES.
export const COUNTRIES: { code: string; name: string; currency: string }[] = [
  { code: "ZA", name: "South Africa", currency: "ZAR" },
  { code: "NG", name: "Nigeria", currency: "NGN" },
  { code: "KE", name: "Kenya", currency: "KES" },
  { code: "GB", name: "United Kingdom", currency: "GBP" },
  { code: "US", name: "United States", currency: "USD" },
  { code: "CA", name: "Canada", currency: "CAD" },
  { code: "AU", name: "Australia", currency: "AUD" },
  { code: "NZ", name: "New Zealand", currency: "NZD" },
  { code: "IE", name: "Ireland", currency: "EUR" },
  { code: "DE", name: "Germany", currency: "EUR" },
  { code: "IN", name: "India", currency: "INR" },
  { code: "AE", name: "United Arab Emirates", currency: "AED" },
  { code: "OTHER", name: "Somewhere else", currency: "" },
];

// "OTHER" is 5 chars but the DB only allows 2-char codes, so store "XX".
export const OTHER_COUNTRY = "XX";

export const SA_BANKS = ["Capitec", "FNB", "Standard Bank", "Absa", "Nedbank", "Discovery Bank", "TymeBank", "Other"];

// Banks whose statements the importer can read automatically.
export const AUTO_IMPORT_BANKS = ["Capitec", "FNB"];

export const ACCOUNT_TYPES = ["checking", "savings", "credit", "cash", "investment"] as const;

export function landingRoute(goal: string | null | undefined): string {
  return GOALS.find((g) => g.value === goal)?.route ?? "/dashboard";
}

/** Tax page is South-Africa-specific (SARS brackets); hide it only when the
 *  user told us they're somewhere else. Unknown country keeps it visible. */
export function showTax(country: string | null | undefined): boolean {
  return !country || country === "ZA";
}
