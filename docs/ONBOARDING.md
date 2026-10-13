# First-run setup wizard

A 5-screen dialog shown once after sign-up. **Every screen is skippable**, closing the dialog skips everything, and every answer is editable in **Settings → Preferences → Your setup** (Edit / Clear). Skipped answers stay `null` and the app behaves exactly as it did before the wizard existed.

## What each answer changes

| Question | Column | What it actually drives |
|---|---|---|
| Main goal | `profiles.primary_goal` | Which page you land on after Finish: spending→Dashboard, budget→Budgets, savings→Goals, investing→Investments, tax→Tax (`landingRoute` in `src/lib/setup.ts`). |
| Country | `country` | Default currency (only when the country *changes*, so a manual currency choice in Settings is never overwritten). Tax page hidden in the sidebar unless country is ZA or unset (`showTax`). |
| Banks (ZA only) | `banks` | Import page shows a "export a CSV" tip for banks without an auto-parser. Auto-detected today: Capitec, FNB (`AUTO_IMPORT_BANKS`). |
| Pay pattern + day | `pay_pattern`, `pay_day` | Budgets use payday→payday periods when pattern is monthly and a day is set (`src/lib/pay-period.ts`; day 31 = last day of month). |
| Accounts | `accounts` rows | First row renames the untouched default "Main Account"; extra rows are inserted. Nothing is created for empty rows. |
| Shares money | `shares_finances` | If yes, a toast links to Accounts → Share after Finish. |

`setup_completed_at` is set on Finish **or** skip, so the wizard auto-shows once. Existing users who finished the old tour were back-filled so they aren't ambushed.

## Flow

1. `useSetup()` (`src/hooks/use-setup.ts`) fetches the answers. A failed fetch counts as "checked, no setup needed" so a network blip never traps a user behind the wizard.
2. `_authenticated.tsx` shows `SetupWizard` first; the product tour only opens once setup is done or skipped (otherwise the two overlays fight).
3. "Edit setup answers" sets `setup_completed_at = null`, which reopens the wizard pre-filled.

## Adding a question

1. Add a nullable column + migration (and mirror it in `src/integrations/supabase/types.ts`).
2. Add the screen to `setup-wizard.tsx` and the field to `useSetup` / `COLS`.
3. **Make it change something concrete.** If you can't name the behaviour, don't ask.
4. Add it to the table above, the Settings card, and the **Setup questions** section of `src/routes/privacy.tsx` (collecting data without disclosing it is the mistake we made once with the Mistral claim, in reverse).

## Pitfalls hit while building this

- `vitest.config.ts` was a copy of `vite.config.ts` (Cloudflare + TanStack plugins), so **no test could run** ("depsOptimizer is required in dev mode"). It's now a minimal config. If tests crash at startup again, check that first.
- The `apply_migration` MCP tool writes to the remote migration table but creates no local file; the local file `20261009193700_profile_setup_answers.sql` was added by hand to keep Preview branches from failing on drift.
- Never use `toISOString().slice(0,10)` for "today" dates: it converts to UTC and can shift the day. Use `toLocalIso`.

## Product tour pitfalls (fixed 2026-10-13)

- **Don't call `scrollIntoView` inside a scroll-listener.** Smooth scrolling fires scroll events, which re-ran it and made the spotlight jitter. Scroll once per step, only re-measure on scroll.
- **Don't test visibility with `offsetParent`** — it's `null` for `position: fixed` elements (the quick-add button). Use `getBoundingClientRect()` width/height > 0. Sidebar and mobile nav share the same `data-tour` names, and one is always `display:none`.
- If no target is visible the step shows centered rather than spotlighting a 0×0 box at the top-left.
- Clicking the dark backdrop no longer ends the tour (it used to mark it complete forever). Esc skips; ←/→ navigate.

## Sign-in providers

Apple sign-in was removed from `src/routes/auth.tsx` (needs the paid Apple Developer Program). To re-add: restore the button, add `"apple"` back to the provider type, and configure the provider in Supabase → Auth → Providers.
