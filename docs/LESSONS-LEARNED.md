# Lessons learned — patterns to spot in any future project

This isn't a changelog (that's what `PITFALLS.md` / `SECURITY-AUDIT.md` /
`FRONTEND-AUDIT.md` are for, with every specific bug and its fix). This
is the five *shapes* those ~38 problems kept taking, so you can
recognize the shape on a brand new project before it becomes a bug
someone has to find later. When in doubt while building or reviewing
anything, run down this list.

---

## 1. "It looks broken but nothing errors"

Something fails silently or behaves inconsistently, with no exception,
no red text, no obvious signal that anything is wrong.

**How to spot it:**
- Any `async` function that flips a loading/busy flag and calls an
  external API — does it have `try/catch/finally`? If an error can be
  thrown and there's no `catch`, the UI can get stuck forever with the
  spinner still going and no message. (Real example: OAuth sign-in
  hung indefinitely until a `try/catch` was added.)
- If a fix "doesn't seem to work," the first question is always **"is
  it actually deployed?"** before touching the code again. Pushing to
  GitHub is not the same as being live unless you have CI/CD and you've
  confirmed the run succeeded.
- If behavior doesn't match what the code says it should do, check
  **which environment/project it's actually pointed at** — `.env`
  files, config files (`wrangler.jsonc`, `supabase/config.toml`), and
  dashboard settings can all drift out of sync with each other and with
  what you *think* is configured.

---

## 2. "The UI lies about what's really happening"

A feature looks like it works — a form submits, a page renders content
— but it's not actually wired to the real data source.

**How to spot it:**
- If there's an admin panel/form that edits table X, **open the actual
  public-facing page's source code and confirm it queries table X**.
  A working save button proves the write path works — it proves
  nothing about the read path.
- A "list" view and a "detail" view of the same kind of thing (a
  portfolio grid and a single project page; an accounts list and an
  account's own page) need to be checked **separately**. One working
  doesn't mean the other does.
- Be suspicious of anything that looks *too* complete right after a
  fresh setup — a demo/seed/fallback value can be so plausible-looking
  that it passes as real content for a long time. Search the codebase
  for hardcoded arrays or seed data before trusting what's on screen.
- In particular: **any aggregate/summary figure calculated from rows
  that might not all belong to the current user** needs an explicit
  ownership filter. This was the single most repeated bug in this
  project (5 separate pages) — RLS controlling what you can *see* is
  not the same as what should count toward *your own* totals.

---

## 3. "The security check has a gap"

A permission or ownership rule exists, but there's a way around it —
for a real attacker, or just for another legitimate user doing
something the rule-writer didn't think of.

**How to spot it:**
- When writing or reviewing a row-level-security policy (or any
  permission check), **test it as the attacker**, not just as the
  legitimate user. Actually try the insert/update/delete you shouldn't
  be able to do, inside a transaction you roll back afterward. Reading
  the policy and reasoning "that looks right" is not the same as
  proving it.
- An `UPDATE` policy with a `USING` clause but no explicit `WITH CHECK`
  silently inherits `USING` for the check too — which usually
  describes which rows you can *reach*, not what you're allowed to
  *change them to*. This exact gap caused three different bugs here.
- Fixing one hole can open another one right next to it (closing an
  ownership-forgery gap here caused an infinite-recursion outage
  between two tables). After any permission fix, re-test the
  surrounding behavior, not just the one thing you changed.

---

## 4. "A secret got out"

A real credential — API key, session token, signing key — ends up
somewhere it shouldn't.

**How to spot it / prevent it:**
- Treat any real token, key, or password as **burned the moment it
  touches a chat, a public repo, or a commit history** — rotate or
  revoke it rather than hoping no one saw it. This applies even to
  "example" or template files; a real-looking value in a `.env.example`
  is still a leaked credential if it's actually real.
- Check that `.gitignore` excludes the **real** secrets file, not a
  decoy with a similar name. (`.dev.vars.example` ignored instead of
  `.dev.vars` — the opposite of what you want — sat unnoticed until
  found during an audit.)
- Never paste a full URL containing `access_token=`, `refresh_token=`,
  or similar into anywhere semi-public, including a debugging chat.
  Redact everything after the `#` or `?` first — the path is usually
  all that's needed to diagnose a problem.

---

## 5. "Works for me, breaks for the next case"

Something is correct for the exact data/environment it was built and
tested against, and silently wrong for a different but equally valid
case.

**How to spot it:**
- Any code parsing numbers, dates, or currency from user input or
  imported files should be checked against **more than one regional
  format**. `"1,234.56"` and `"1.234,56"` are both common and mean
  different things — code that assumes one will quietly corrupt the
  other. (A financial import bug like this doesn't error — it just
  produces a wrong number that looks plausible.)
- Anything with a generic default name from a starter template (a
  Cloudflare Worker name, a default project name) **will eventually
  collide** the moment a second project uses the same unmodified
  template. Rename it immediately, don't wait for the collision to
  prove it's a problem.
- If you write documentation that describes what your app does (a
  privacy policy, a README, API docs), **verify it against the actual
  code** — don't describe a feature because you found an API key for
  it sitting in `.env`. An unused credential doesn't mean the feature
  it's named after actually exists.

---

## Quick checklist before treating something as "done"

- [ ] Every `async` action that sets a loading state has a `catch`
- [ ] Confirmed the fix is actually deployed, not just pushed
- [ ] Checked `.env`/config files match what you *think* is configured
- [ ] For any "admin edits X" feature: opened the public page's code
      and confirmed it reads from the same X
- [ ] For any summary/total/aggregate number: confirmed it's scoped to
      what the current user actually owns, not everything they can see
- [ ] For any new permission/RLS policy: tried to break it as an
      attacker, not just read it and assumed it's correct
- [ ] No real secret appears in any file tracked by git — checked
      `.gitignore` covers the actual secrets file, by name, exactly
- [ ] Any number-parsing code tested against more than one regional
      format
- [ ] Any resource name (Worker, project, service) explicitly set, not
      left on a template's default

## RLS performance pass (2026-12-17)

Supabase's linter flagged 24 policies that call `auth.uid()` directly (re-evaluated for every row) and 5 foreign keys with no index. Migration `20261216233209_rls_initplan_and_fk_indexes.sql` wraps each call as `(select auth.uid())` and adds the indexes. Nothing else about the policies changed (names, commands, roles and logic are identical).

How it was checked: a throwaway transaction created four users (owner, view-only share, edit share, stranger), recorded what each could read, insert, update and delete, applied the migration, ran the same probe again, then rolled everything back. The before and after output was identical (view-only can't write, editor can't impersonate the owner, stranger sees nothing of other people's data). Repeat this kind of probe before any change to RLS on financial data.

Deliberately NOT changed: the "multiple permissive policies" warnings (merging policies changes who can do what, for no real gain at this size) and the "unused index" notes (the app has few users, so almost no index has been used yet).

Note: signing up creates a default account for each new user, so a brand-new user legitimately sees 1 account.

## A secret key was committed in `.env` (2026-12-24)

`.env` has been tracked in git since early in the project (it was committed before `.gitignore` listed it, and `.gitignore` does not un-track a file that is already tracked). It held a `MISTRAL_API_KEY` that nothing in the code uses, and an earlier, different key appears in the history too. With the repo public, both keys must be treated as leaked: **revoke them at console.mistral.ai → API keys**. Removing the line from the file does not un-leak a key that is in git history.

What `.env` may contain: only the Supabase URL, project id and *publishable* key (those are public by design and are needed for the build). Never put a secret key there. Secrets go in Cloudflare (Worker → Settings → Variables and Secrets, or `wrangler secret put`) or GitHub Actions secrets, and local ones in `.dev.vars`, which is git-ignored.

Rule: `git rm --cached <file>` is needed to stop tracking a file that was added before it was ignored.

## Supabase free plan pauses idle projects (2026-12-28)

A free Supabase project is paused after about 7 days without activity. Waking it can take a minute and, once, our tooling got a "password authentication failed" error until it was fully awake. `.github/workflows/keep-supabase-awake.yml` sends one small API request every 4th day (and on demand from the Actions tab). If it ever fails the run turns red and GitHub emails the repo owner, which usually means the project is already paused: restore it in the Supabase dashboard. It uses only the publishable (anon) key, which is public by design. GitHub disables scheduled workflows after 60 days with no commits to the repo; re-enable it from the Actions tab if that happens. A paid Supabase plan removes the pausing entirely.

## Password reset: recovery link skipped the "new password" page (2026-12-28)

**Symptom:** the reset email arrived, but clicking it either signed the user straight into the dashboard without asking for a new password, or showed "Link expired or invalid".

**Causes and fixes:**
1. Supabase only redirects to `/reset-password` if that exact URL is in *Authentication → URL Configuration → Redirect URLs*. Otherwise it falls back to the Site URL (the home page). The home route redirects any signed-in visitor to `/dashboard`, so the freshly created recovery session sent them there. Now `src/routes/index.tsx` checks the URL hash (`type=recovery` or `error=`) first, before touching the Supabase client (which consumes the hash), and forwards to `/reset-password` with the hash intact. The flow works even if the Redirect URL list is wrong.
2. `/reset-password` gave up after 2.5 s. Verifying the link is a network call, so on mobile or while the database wakes it could time out. It now waits 10 s.
3. Expired or already-used links (`#error=access_denied&error_code=otp_expired`) are now reported as such. Some email apps pre-open links and use them up.

**Supabase settings that must be right** (dashboard, can't be set from code): Redirect URLs contains `https://<your-domain>/reset-password`; Site URL is the app's real address. On the free plan, Supabase's built-in email sender only delivers to your own team's addresses and is capped at a few emails per hour, so reset emails to other people can silently never arrive until custom SMTP is set up.
