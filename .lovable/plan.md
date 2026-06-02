## Goal

Enforce that every transaction belongs to an account, give each account its own transaction view, and keep a combined "all accounts" overview.

## Changes

### 1. Require an account on transactions
- In `TransactionDialog` (`src/routes/_authenticated/transactions.tsx`), make the Account select **required** (no "None" option, validated before submit). If the user has zero accounts, replace the form with an empty state: "Add an account first" + button linking to `/accounts`.
- Disable the "New transaction" button on the Transactions page when `data.accounts.length === 0`, with a tooltip/inline hint and a link to `/accounts`.
- Same treatment for the recurring schedule path (it shares the dialog).
- Apply the same guard on the Dashboard's "Quick add" (if present) and on `/import` (block CSV import until at least one account exists, and require choosing the target account — already the case, just verify).

### 2. Per-account transactions view
- Add an **Account filter** dropdown to the existing filter bar on `/transactions` (All accounts / each account). Wire it into the existing `filtered` memo.
- On the Accounts page, make each account card clickable → navigates to `/transactions?account=<id>`. The transactions page reads the `account` search param and preselects the filter.

### 3. Combined overview
- The existing `/transactions` page with "All accounts" selected already shows everything. Add a small **per-account summary strip** at the top: one chip per account showing name + current balance + count of transactions in current filter, plus a "Total" chip. Clicking a chip sets the account filter.
- The Dashboard already aggregates across accounts; no change needed there beyond confirming totals still include all accounts.

### 4. Data layer
- No schema change required (`account_id` stays nullable in DB to preserve existing rows), but the UI will always send a non-null `account_id` going forward.
- Optional: add a one-time toast on the Transactions page if any legacy rows have `account_id = null`, prompting the user to assign them — **skip unless you want it**.

## Technical notes

- Search param via TanStack Router: `Route.useSearch()` with a `validateSearch` for `{ account?: string }`.
- Keep all logic in the existing route files; no new routes.
- No backend/RLS changes.

## Out of scope

- Transfers between accounts (separate feature).
- Making `account_id` NOT NULL in the DB (would break historical rows).

Confirm and I'll implement.
