## Goal
Two upgrades to the Transactions page:
1. First-class recurring transactions (create/edit standalone, not only as a side-effect of a new transaction).
2. Bulk selection with mass edit and mass delete.

## 1. Recurring transactions

The `recurring_transactions` table, the auto-post logic, and the read-only schedules card already exist. What's missing is a way to add/edit a schedule directly.

- Add a **"New recurring"** button next to *New transaction* (icon: Repeat).
- New `RecurringDialog` (reused for create + edit): fields = description, type, amount, account, category, frequency (daily/weekly/monthly/yearly), start / next occurrence, notes, active.
  - On create: insert into `recurring_transactions` with `next_occurrence = start date`.
  - On edit: update the row.
- In the existing "Recurring schedules" card, add an edit (pencil) button per row that opens the dialog with the row prefilled.
- Remove the "Make this recurring" toggle inside the New-transaction dialog to avoid two ways to do the same thing (simpler mental model; recurring lives in its own flow).
- Keep the existing "Post N due" button and auto-post-on-dashboard behavior untouched.

## 2. Mass edit / delete

- Add a leftmost checkbox column in the transactions table + a header checkbox (select all filtered).
- Track `selectedIds: Set<string>` in component state; clear when filters change.
- When ≥1 row is selected, show a sticky action bar above the table:
  - `N selected` label
  - **Edit** button → opens `BulkEditDialog`
  - **Delete** button → confirm, then delete
  - **Clear selection**
- `BulkEditDialog` fields (each with a "change" toggle so untouched fields are left alone):
  - Category (from all categories, filtered by matching type when possible)
  - Account
  - Date
  - Type (income/expense) — with warning that this may affect categories
  - Notes (replace)
  Only fields the user opts to change are included in the `.update()`; applied via a single `.update(patch).in("id", ids)` call.
- Bulk delete: `.delete().in("id", ids)`. Transfer rows (with `transfer_group_id`) are excluded from selection (checkbox disabled) to avoid orphaning half a transfer — matches existing single-row edit rule.
- After either action: toast, invalidate `transactions-page`, `dashboard`, `budget-goal-alerts`, clear selection.

## Files to change
- `src/routes/_authenticated/transactions.tsx` — add checkboxes, selection bar, `BulkEditDialog`, `RecurringDialog`, new-recurring button, edit-schedule button; drop the inline "make recurring" section.

No DB migration needed — schema already supports both features.

## Out of scope
- Editing an already-posted recurring transaction retroactively updates future occurrences only (schedule edit changes the schedule; past posts stay as-is).
- Skipping / pausing a single occurrence (the existing active toggle already pauses the whole schedule).
