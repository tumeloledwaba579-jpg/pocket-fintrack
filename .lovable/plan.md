# Quick Add Transactions

Right now adding a transaction requires navigating to Transactions → clicking "Add" → filling a full dialog. We can make it dramatically faster.

## What to build

**1. Global Quick-Add FAB (Floating Action Button)**
A round "+" button pinned to the bottom-right of every authenticated page. Clicking it opens a compact dialog anywhere in the app — no navigation required.

**2. Streamlined form (single screen, keyboard-first)**
Reduce fields to the essentials with smart defaults:
- **Amount** (auto-focused, numeric keypad on mobile)
- **Type toggle** — Expense / Income (Expense default)
- **Description** with autocomplete from previous transactions (typing "Uber" auto-selects the category used last time)
- **Category** — auto-suggested from description via existing `category-rules` + last-used fallback
- **Account** — defaults to last used
- **Date** — defaults to today, with "Today / Yesterday" quick chips
- Notes and recurring hidden behind an "More options" toggle

**3. Keyboard shortcut**
Press `N` anywhere in the app to open Quick Add. `Enter` saves, `Esc` closes.

**4. Smart defaults & memory**
Remember the last-used account and last-used type in localStorage so repeat entries are 2 taps: amount → save.

**5. Post-save affordance**
After saving, show a toast with an "Add another" action that reopens the dialog with the same account/type prefilled — for logging multiple items in one sitting (e.g., after a shopping trip).

## Out of scope

- Voice input / receipt photo OCR (OCR already exists on Import page)
- Split transactions
- Bulk paste
- Changes to the existing full Add/Edit dialog on the Transactions page (kept as-is for power users)

## Technical notes

- New component `src/components/quick-add-transaction.tsx` containing the FAB + Dialog.
- Mount once in `src/routes/_authenticated.tsx` so it's available on every authed route.
- Reuse `fetchCategoryRules` + `matchCategoryId` from `src/lib/category-rules.ts` for auto-categorization.
- Description autocomplete: query distinct recent descriptions from `transactions` (last 90 days, limit 50) via a lightweight `useQuery`.
- On save: invalidate `["transactions-page"]`, `["dashboard"]`, `["budget-goal-alerts"]` query keys.
- Store last-used `account_id` and `type` under `sm:quick-add:last` in localStorage.
- FAB hidden when any dialog is already open (avoid stacking) and hidden on `/settings` mobile to avoid overlap with sticky footers if needed.
- Add `N` keydown listener on the layout, ignoring events when focus is in an input/textarea/contenteditable.
- Add a tour step pointing to the FAB so first-time users discover it.
