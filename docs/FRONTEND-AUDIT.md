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

## Not yet checked (ran out of scope for this pass)

- `import.tsx` (728 lines, the largest untouched file) — CSV import
  robustness, duplicate detection, malformed-file handling
- The Mistral AI integration's behavior under real failure conditions
  (rate limits, malformed responses) beyond what's visible in
  `prices.functions.ts`
- `categories.tsx` and `budgets.tsx` in detail (lower risk — both are
  purely personal with no `account_id`, so the sharing-pollution bug
  class doesn't apply to them at all)
