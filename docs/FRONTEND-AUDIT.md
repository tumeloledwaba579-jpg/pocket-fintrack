# Frontend audit

Date: 2026-09-28/29. A code-level pass looking for the same class of bug
dl interiors had (pages that look correct but are secretly wired wrong),
plus general error-handling review. This complements `SECURITY-AUDIT.md`,
which covers the database/RLS layer.

## The big one: personal totals were silently polluted by shared accounts

**The bug:** `dashboard.tsx` (Total Balance, income/expense, category
breakdown, 6-month trend), `analytics.tsx` (every insight on that page),
`tax.tsx` (tax-year deduction estimates), and `investments.tsx` (portfolio
value) all fetched accounts/transactions/holdings with **no ownership
filter at all** — just `.select("*")`, relying entirely on RLS to decide
what rows come back.

That's fine for pages like `accounts.tsx` or `transactions.tsx`, where
seeing a shared account's data *is the point*. It's a real correctness bug
for pages whose whole job is "summarize **your** finances": the moment
account sharing (a real, intended feature) is used at all, every one of
these aggregate figures silently includes money that isn't the viewer's.
Concretely: if Account X is shared with you, your "Total Balance" on the
dashboard becomes *your balance + the account owner's balance*, your tax
deduction estimate includes *their* donations/medical/retirement
contributions, and so on. Nothing errors or looks obviously wrong — the
number is just quietly incorrect, which is the worst kind of bug for a
finance app specifically, since people make real decisions based on it.

**Why it wasn't caught by the RLS audit:** RLS was doing exactly what it
was told — correctly allowing a shared user to *see* the account and its
transactions. The bug is entirely in the frontend's aggregation logic
assuming "everything I can see is mine," which stopped being true the
moment sharing shipped.

**The fix:** added `ownedAccountIds()` / `isOwnedForAggregation()` to
`src/lib/finance.ts` and used them to scope every aggregate figure on
these four pages to accounts the viewer actually owns (or transactions
with no `account_id` at all, which RLS guarantees are already theirs).
Per-account figures — like each account card's own balance in
`accounts.tsx`, which correctly sums only that one account's transactions
— were already right and didn't need this; it's specifically the
"summarize everything" pages that needed scoping.

**`investments.tsx` specifically:** since it's a flat, ungrouped "my
portfolio" list (not grouped per-account), shared holdings are excluded
from the list and total entirely for now, rather than mixed in
unlabeled. If you want shared holdings visible there too, that's a
UI design decision (grouping by account, labeling shared rows) rather
than a one-line fix.

**Known limitation, left alone:** `postDueRecurringTransactions()` (in
`src/lib/recurring.ts`) only auto-posts overdue recurring transactions
for the calling user's own `user_id`, even on a shared account. Whether
a collaborator's login should be able to trigger posting on the account
owner's behalf is a product decision, not a bug — documented here rather
than changed silently (same note as in `SECURITY-AUDIT.md`).

## Sharing UI gaps (fixed)

- **Delete/Share buttons showed on every account card**, including
  accounts merely shared with you, not owned by you. RLS correctly
  blocked the underlying write, but Supabase returns "success, 0 rows
  affected" for a no-op delete — so clicking Delete on a shared account
  likely showed a success toast while nothing happened. Fixed: these
  buttons now only render for the actual owner.
- **No way for a recipient to leave a share.** The RLS policy allowing
  this was added during the security audit, but no UI ever called it.
  Fixed: non-owned account cards now show a "Shared with you" badge and
  a Leave button instead of Share/Delete.

## Checked and found correct

- `auth.tsx` — OAuth and email sign-up error handling both correctly
  reset loading state and surface a message on failure. No repeat of
  the dl-interiors "missing try/catch, infinite spinner" bug here.
- A broader scan for `const { error } = await supabase...` calls whose
  error is never checked turned up several candidates, but all were
  false positives from multi-line calls pushing the `if (error)` check
  outside a narrow scan window — actual error handling is consistently
  solid across the codebase.
- `investments.tsx`'s "Add sample portfolio" data is an explicit,
  user-triggered button (with a toast explaining it's sample data you
  can edit/delete) — not a silent fallback pretending to be real data
  like dl interiors' portfolio bug. No issue.
- `accounts.tsx`'s per-account balance calculation correctly scopes to
  that one account's own transactions regardless of who entered them —
  this is the one place "sum everything tied to this account" is
  actually the right behavior.

## `import.tsx`: a 1000x amount bug, and duplicate-detection scoped too broadly

**Amounts in "1.234,56" format silently imported ~1000x too small.**
`parseAmount()` assumed a comma is always a thousands separator and a dot
is always the decimal point — true for US-style "1,234.56", but SA/EU
exports commonly use "1.234,56" (dot for thousands, comma for the
decimal). Proved with a standalone reproduction before fixing:

```
parseAmount("1,234.56")  ->  1234.56   (correct)
parseAmount("1.234,56")  ->  1.234     (WRONG — should be 1234.56)
```

A R1,234.56 transaction in that format would import as R1.234 — silently,
with no error, no warning, just a wildly wrong number sitting in the
user's transaction history. Given this app's own Capitec/FNB PDF parsers
already produce correctly-formatted amounts (checked separately — see
below), this specifically affected manual/generic CSV imports from any
source using the comma-decimal convention.

Fixed by detecting which separator actually comes *last* in the string
(that one is the real decimal point; strip the other one entirely as a
thousands separator) instead of assuming a fixed convention. Verified
against 12 cases including both conventions, negative amounts, and
multi-group thousands separators (`"1.234.567,89"`, `"1,234,567.89"`) —
all correct. The bank-specific PDF parsers (`bank-pdf.ts`'s `parseMoney`/
`fnbAmount`) have their own simpler amount handling scoped to known SA
bank statement formats, which only ever use the "1,234.56" convention in
practice — not changed, not in need of the same fix.

**Duplicate detection checked against every transaction the user could
see, not the account being imported into.** `existingKeys` (used to flag
"this row already exists, skip it") was built from literally every
transaction visible via RLS — including other accounts, and (since the
sharing extension) shared accounts too — rather than the specific
account selected in the import form. `accountId` wasn't even in the
preview calculation's dependency list, so switching the target account
didn't re-evaluate duplicates at all. Net effect: a coincidentally
similar transaction sitting in a *different* account (e.g. the same
rent amount paid from two accounts, or something in a shared account)
could cause a genuinely new transaction to be silently skipped as a
"duplicate" — not a security issue, but a real data-completeness one.
Fixed by scoping the existing-transaction lookup to
`account_id === accountId` and adding `accountId` to the dependency list.

**Left as a minor polish item, not fixed:** the chunked insert loop (500
rows at a time) reports only the error message on a mid-import failure,
not how many rows had already succeeded in prior chunks. Not a
correctness issue — retrying is safe since duplicate-detection (now
correctly scoped) will skip whatever already made it in — just a UX
clarity gap worth addressing separately.

## Checked and found correct (continued)

- Custom CSV parser (`parseCsv`) handles quoted fields, escaped quotes,
  and CRLF/LF line endings correctly for standard RFC4180-ish CSV.
- `normalizeDate` handles ISO, `DD/MM/YYYY`-style, and falls back to
  JS's native `Date` parsing reasonably.
- The PDF bank-statement parsers are intentionally scoped to Capitec/FNB
  layouts specifically (by design, per the file's own comments) and
  correctly reject statements they don't recognize rather than guessing.

## There is no Mistral AI integration anywhere — and the privacy policy wrongly said there was

Went looking to audit "the Mistral AI integration's failure handling" as
planned, and found there's **no Mistral usage anywhere in this codebase
at all.** `prices.functions.ts` (the only plausible candidate) calls
Yahoo Finance's public market data API, not Mistral. "Auto-categorize" in
`import.tsx`/`categories.tsx` is plain keyword matching against
`category_rules` — no AI involved. A full-text search for `mistral`,
`categorize`-adjacent AI terms, and generic `llm`/`chat.completion`/
`inference` patterns across `src/` turned up nothing. `MISTRAL_API_KEY`
is genuinely dead configuration — not wired to any feature.

**This matters beyond "the AI audit had nothing to check":** the draft
Privacy Policy (`src/routes/privacy.tsx`, written earlier this session)
contained a section claiming "transaction categorization or financial
insights send relevant data to a third-party AI provider (Mistral AI)" —
which is simply false. A privacy policy describing data sharing that
doesn't happen is actively wrong, not just imprecise, so this was
corrected immediately to accurately describe the one real third-party
call this app makes (Yahoo Finance price lookups by ticker symbol only,
no personal/account data sent).

**Worth reconsidering given this:** the earlier advice to "rotate the
Mistral key" assumed it was in active use. Since nothing depends on it,
**revoking it outright** (rather than rotating to a new one) may be the
simpler move, unless there's a concrete plan to build an AI feature
soon — in which case rotate it and this note can be deleted once that
feature exists and this section of the privacy policy is updated to
match.

## Correction: `budgets.tsx` had the pollution bug too

Earlier in this doc (and in `SECURITY-AUDIT.md`) it's noted that
`budgets`/`goals`/`categories`/`category_rules` have no `account_id`
column, so "the sharing-pollution bug class doesn't apply to them at
all." That's true for the `budgets` table's own rows — but it missed
that **budget progress is calculated from `transactions`**, which *does*
include shared accounts' data. `spentByCat` summed every visible expense
transaction with no ownership filter, so a collaborator's spending on a
shared account silently counted against this user's own personal budget,
making it look like they were closer to (or over) budget than they
actually were. Fixed with the same `ownedAccountIds()` /
`isOwnedForAggregation()` pattern as the other four pages, now fetching
`accounts` alongside budgets/categories/transactions to know what's
actually owned.

**Checked and confirmed clean:** `goals.tsx` doesn't query transactions
at all (progress appears to be tracked independently, not derived from
spending), so no fix needed there. `categories.tsx`'s one transactions
query (backfilling a new category rule) is correctly scoped with
`.eq("user_id", user.id)` already — appropriate there specifically,
since a new personal categorization rule should only ever apply to your
own transactions.

This is now the fifth page with this exact bug class (after dashboard,
analytics, tax, and investments) — worth treating as a standing rule for
any future page: **any aggregate calculated from `transactions`,
`holdings`, or `recurring_transactions` needs an explicit ownership
filter, full stop, because RLS alone will not tell you whether a row
belongs to you or was merely shared with you.**
