// Shared types and helpers for the finance app
export type Tx = {
  id: string;
  amount: number;
  type: "income" | "expense";
  description: string;
  notes: string | null;
  occurred_on: string;
  account_id: string | null;
  category_id: string | null;
  created_at: string;
  transfer_group_id?: string | null;
  user_id?: string;
};

export type Account = {
  id: string;
  name: string;
  type: "checking" | "savings" | "credit" | "cash" | "investment";
  starting_balance: number;
  currency: string;
  user_id: string;
};

/**
 * Which account IDs the current user actually OWNS, as opposed to
 * accounts merely shared with them.
 *
 * Why this exists: once an account is shared, RLS correctly lets the
 * recipient (and the owner) SELECT that account and its
 * transactions/holdings/recurring transactions — that's the point of
 * sharing. But a personal "Total Balance" / "Income this month" / tax
 * summary figure should only ever reflect the viewer's OWN money, or
 * every recipient's numbers get silently polluted by someone else's
 * account the moment sharing is used at all. Use this to filter
 * accounts/transactions/holdings down to "mine" before summing
 * anything for a personal aggregate figure.
 */
export function ownedAccountIds(accounts: Pick<Account, "id" | "user_id">[], userId: string | undefined): Set<string> {
  return new Set(userId ? accounts.filter((a) => a.user_id === userId).map((a) => a.id) : []);
}

/**
 * True if a row (transaction/holding/recurring transaction) should count
 * toward the current user's own personal totals: either it's not tied to
 * any account at all (in which case RLS guarantees it's already theirs),
 * or its account is one they actually own.
 */
export function isOwnedForAggregation(row: { account_id: string | null }, owned: Set<string>): boolean {
  return row.account_id == null || owned.has(row.account_id);
}

export type Category = {
  id: string;
  name: string;
  kind: "income" | "expense";
  color: string;
};

export const CURRENCIES = [
  "USD", "EUR", "GBP", "ZAR", "JPY", "CAD", "AUD", "CHF", "CNY",
  "INR", "BRL", "MXN", "SEK", "NOK", "DKK", "PLN", "NZD", "SGD",
  "HKD", "AED", "NGN", "KES",
];

const CURRENCY_LOCALES: Record<string, string> = {
  ZAR: "en-ZA",
  EUR: "en-IE",
  GBP: "en-GB",
  JPY: "ja-JP",
  CAD: "en-CA",
  AUD: "en-AU",
  CHF: "de-CH",
  CNY: "zh-CN",
  INR: "en-IN",
  BRL: "pt-BR",
  MXN: "es-MX",
  SEK: "sv-SE",
  NOK: "nb-NO",
  DKK: "da-DK",
  PLN: "pl-PL",
  NZD: "en-NZ",
  SGD: "en-SG",
  HKD: "en-HK",
  AED: "ar-AE",
  NGN: "en-NG",
  KES: "en-KE",
};

export function formatCurrency(n: number, currency = "USD") {
  const locale = CURRENCY_LOCALES[currency] ?? "en-US";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    maximumFractionDigits: 2,
  }).format(n);
}

export function formatDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Keyword rules mapping a transaction description to one of the default
// category names created for every new user. Used to auto-assign a sensible
// default category on import so analytics aren't full of "Uncategorised".
const CATEGORY_RULES: { category: string; keywords: string[] }[] = [
  { category: "Groceries", keywords: ["checkers", "pick n pay", "pnp", "woolworths", "woolies", "spar", "shoprite", "food lover", "grocer", "supermarket", "boxer", "usave"] },
  { category: "Dining", keywords: ["restaurant", "cafe", "coffee", "starbucks", "mcdonald", "kfc", "nando", "steers", "wimpy", "debonairs", "uber eats", "mr d", "burger", "pizza", "takeaway", "bar ", "grill"] },
  { category: "Transport", keywords: ["uber", "bolt", "taxi", "fuel", "petrol", "engen", "shell", "bp ", "sasol", "caltex", "gautrain", "parking", "toll", "transport", "garage"] },
  { category: "Housing", keywords: ["rent", "bond", "mortgage", "levy", "body corporate", "municipal", "rates"] },
  { category: "Utilities", keywords: ["eskom", "electricity", "prepaid", "water", "vodacom", "mtn", "telkom", "cell c", "rain ", "afrihost", "fibre", "wifi", "airtime", "data", "dstv", "netflix", "spotify", "showmax"] },
  { category: "Entertainment", keywords: ["cinema", "ster-kinekor", "nu metro", "game", "playstation", "xbox", "steam", "ticket", "event", "concert", "movies"] },
  { category: "Health", keywords: ["pharmacy", "clicks", "dis-chem", "dischem", "doctor", "dentist", "medical", "hospital", "gym", "virgin active", "planet fitness"] },
  { category: "Shopping", keywords: ["takealot", "amazon", "mr price", "edgars", "truworths", "foschini", "cotton on", "h&m", "zara", "sportscene", "store", "retail", "clothing"] },
  { category: "Salary", keywords: ["salary", "wage", "payroll", "stipend", "income"] },
  { category: "Freelance", keywords: ["freelance", "invoice", "consulting", "contract"] },
  { category: "Investments", keywords: ["dividend", "interest", "investment", "easyequities", "satrix", "return"] },
];

export function categoriseDescription(description: string, type: "income" | "expense"): string {
  const d = (description || "").toLowerCase();
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some(k => d.includes(k))) return rule.category;
  }
  return type === "income" ? "Salary" : "Other";
}

