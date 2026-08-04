# Bulk recurring

Let users mark many items as recurring in one action, in both places recurring already exists.

## 1. Import preview (`src/routes/_authenticated/import.tsx`)

Today each preview row has its own recurring checkbox + frequency select. Add a bulk control:

- Add a row-selection checkbox column to the preview table plus a header "select all / select visible" checkbox.
- When one or more rows are selected, show a small action bar above the table: a frequency dropdown (daily / weekly / monthly / yearly) + "Mark recurring" and "Clear recurring" buttons.
- "Mark recurring" writes the chosen frequency into `recurringMarks` for every selected row; "Clear recurring" removes those entries.
- Selection also powers a "Delete selected" button, reusing the existing row-removal logic.
- Import behaviour is unchanged: the existing code already turns every entry in `recurringMarks` into a `recurring_transactions` schedule.

## 2. Transactions page (`src/routes/_authenticated/transactions.tsx`)

The multi-select bar already has "Bulk edit" and "Delete". Add "Make recurring":

- New button opens a small dialog asking only for frequency (plus an optional start date, default: each transaction's own date).
- On confirm, insert one `recurring_transactions` row per selected transaction, copying description, amount, type, account, category and notes, with `next_occurrence` = the next date after the transaction date for the chosen frequency (uses the existing `advance` helper) and `active: true`.
- Transfer rows stay excluded, matching the existing bulk-action rules.
- Skip duplicates: if a selected transaction's description + amount + account already has an active schedule, don't create a second one; report how many were created and how many skipped in the success toast.
- Refresh the recurring list and clear the selection afterwards.

## Technical notes

- Frequency type and `advance` come from `src/lib/recurring.ts`; no schema changes needed.
- Inserts are done in a single `supabase.from("recurring_transactions").insert([...])` call per action.
- Existing per-row recurring controls remain, so nothing regresses for single-item use.
