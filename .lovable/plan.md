## First-time user tutorial

Add a guided walkthrough that shows the first time a new user signs in, teaching the core flows of Smart Money.

### Format

A lightweight in-app product tour overlaid on the real dashboard — not a separate marketing page. Uses a spotlight/tooltip pattern (custom-built, no extra library) with:
- Dimmed backdrop
- Highlighted target element with a rounded outline
- Floating tooltip card: step title, short description, "Back / Next / Skip" controls, step counter (e.g. "2 of 6")

### Steps (on the Dashboard)

1. **Welcome** — centered modal, no target. "Welcome to Smart Money — a 30-second tour."
2. **Accounts** — highlight the "Accounts" sidebar link. "Start by adding your bank, cash, or credit accounts here."
3. **Transactions** — highlight "Transactions". "Log income and expenses, or import them from a CSV/PDF."
4. **Recurring & bulk edit** — highlight the transactions link again with a note about the ↻ recurring button and bulk-select toolbar.
5. **Budgets & Goals** — highlight both links together. "Set monthly limits and savings targets."
6. **Analytics** — highlight "Analytics". "See spending trends and category breakdowns."
7. **Settings** — highlight "Settings". "Change your currency, theme, and preferences here."
8. **Done** — centered modal. "You're all set." Button: "Finish".

Mobile: same steps but targets the top mobile nav strip; tooltip renders as a bottom sheet.

### Trigger logic

- Store `onboarding_completed_at` on a new `public.profiles` row (created on first sign-in via existing auth flow, or upserted the first time the tutorial component mounts).
- The `_authenticated/dashboard` route checks the flag on mount; if unset, the tour launches automatically.
- Mark completed when the user reaches step 8 or clicks Skip.
- Add a "Replay tutorial" button in Settings so users can re-run it anytime.

### Technical details

New files:
- `src/components/onboarding/tour.tsx` — the overlay component (backdrop, spotlight, tooltip). Uses `getBoundingClientRect` on target selectors and updates on scroll/resize.
- `src/components/onboarding/steps.ts` — step definitions (target selector, title, body, placement).
- `src/hooks/use-onboarding.ts` — reads/writes the completion flag via Supabase, exposes `{ shouldShow, start, complete, skip }`.

DB migration:
- `public.profiles` table if it doesn't already exist: `id uuid pk references auth.users`, `onboarding_completed_at timestamptz`, standard `updated_at`. RLS: users select/update their own row. GRANTs to `authenticated` and `service_role`. Trigger on `auth.users` insert to create the profile row (via SECURITY DEFINER function in `public`).
- If a `profiles` table already exists, just add the `onboarding_completed_at` column.

Sidebar links get stable `data-tour="accounts"` etc. attributes so the tour can target them without brittle CSS selectors.

Settings page: new "Replay tutorial" button that clears the flag and navigates to `/dashboard`.

### Out of scope

- No video, no external tour library (react-joyride etc.).
- No per-page micro-tours beyond the single dashboard-based walkthrough.
- No A/B variants or analytics events.
