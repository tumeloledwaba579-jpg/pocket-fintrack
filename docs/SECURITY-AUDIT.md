# Security audit — Row Level Security (RLS)

Date: 2026-09-28. This covers a full pass over every RLS policy on the
financial tables (`accounts`, `transactions`, `account_shares`, plus a
check that `budgets`/`goals`/`holdings`/`recurring_transactions`/
`categories`/`category_rules` are correctly locked to their owner) and
the server-side code that talks to Supabase with elevated privileges.

Every bug below was **proven with an adversarial SQL test**, not just
read off the policy definitions — each one actually performed the bad
action as the attacking user inside a transaction that was then rolled
back (no real data was touched). This matters because RLS bugs are easy
to get wrong on paper and only really confirmed by trying the attack.

## Bugs found and fixed

### 1. A shared-account "editor" could steal another person's transaction

**The attack:** User A owns Account X and shares it with User B with
'edit' permission (so B can add/edit transactions on X — a normal,
intended feature). B could then run:
```sql
update transactions set account_id = '<B''s own private account>' where id = '<A''s transaction>';
```
This succeeded. The transaction — still showing `user_id = A` — now
silently vanished from Account X's ledger and reappeared in B's own
private account. A would still technically "own" the row (so it
wasn't a total loss of access) but Account X's balance/history would
now be wrong, and the transaction is sitting in an account A never
shared anything with B about.

B could also run:
```sql
update transactions set user_id = '<B's own id>' where id = '<A''s transaction>';
```
which succeeded too — directly re-attributing someone else's
transaction to themselves.

**Why:** `transactions`' `UPDATE` policy had a `USING` clause but no
explicit `WITH CHECK`. Postgres defaults a missing `WITH CHECK` to the
same expression as `USING` — and that expression's first branch,
`auth.uid() = user_id`, doesn't care what account_id is being changed
*to*. RLS also can't see the *old* row in a `WITH CHECK`, only the
proposed new one, so no policy alone could fully close this.

**Fix:** a `BEFORE UPDATE` trigger (`tg_transactions_guard_update`)
that explicitly compares old vs. new: `user_id` can never change, and
`account_id` can only be changed by the transaction's own creator (not
by someone who merely has edit access to the account it's currently
in). The `UPDATE` policy's `WITH CHECK` was also tightened as a second,
independent line of defense.

### 2. Any authenticated user could insert a transaction into someone else's account

**The attack:** a user with only 'view' access to a shared account — or
a complete stranger with no share at all — could run:
```sql
insert into transactions (user_id, amount, description, account_id)
values ('<their own id>', 999, 'not theirs', '<someone else''s account>');
```
and it succeeded either way.

**Why:** the original "own tx all" policy only checked
`auth.uid() = user_id` — it never looked at `account_id` at all for
inserts. As long as you set `user_id` to your own id, you could point
`account_id` at any account in the entire database.

**Fix:** "own tx all" now also requires
`account_id is null or can_edit_account(account_id)` — matching the
constraint that already existed on the separate "shared txs insert"
policy, which this one was undermining.

### 3. `accounts` ↔ `account_shares` circular policy ("infinite recursion detected")

**What happened:** while fixing the above, locking `account_shares`'s
own policy down to verify real ownership (see #4) caused every query
against `accounts` *or* `account_shares` to fail outright with
`infinite recursion detected in policy`. Not a data leak — a total
outage of both tables for every user, including reads.

**Why:** `accounts`' "shared accounts select" policy queried
`account_shares` inline in its `USING` clause. `account_shares`'s
"owners manage shares" policy (hardened per #4) queried `accounts`
inline in its own `USING` clause. Each policy's evaluation expanded
into a query that needed the other policy evaluated, which expanded
back into the first — an unbounded loop.

**Fix:** `accounts`' policy was rewritten to call the existing
`can_access_account()` `SECURITY DEFINER` function instead of querying
`account_shares` inline. A `SECURITY DEFINER` function's body runs
without re-triggering the caller's RLS the same way a plain inline
subquery does, which breaks the cycle. This is exactly why that helper
function existed in the first place — it just wasn't being used
everywhere it needed to be.

### 4. `account_shares` "owners manage shares" didn't verify real ownership

**The attack:** any authenticated user could run:
```sql
insert into account_shares (account_id, owner_id, shared_with_user_id, permission)
values ('<someone else''s account>', '<attacker''s own id>', '<attacker''s own id>', 'edit');
```
Because the original policy only checked `auth.uid() = owner_id` — it
never verified that `owner_id` actually owns `account_id`. Setting
`owner_id` to yourself passes that check regardless of whose account
you named.

**Fix:** added `exists (select 1 from accounts a where a.id = account_id and a.user_id = owner_id)`
to both `USING` and `WITH CHECK`, so a share can only be created for an
account the claimed owner genuinely owns. (Note: this fix directly
caused bug #3 above — the recursion — since it introduced a query
against `accounts` inside `account_shares`'s own policy.)

## What was checked and found correct

- **`budgets`, `goals`, `holdings`, `recurring_transactions`,
  `categories`, `category_rules`**: all strictly `auth.uid() = user_id`,
  no sharing extension at all. Not a leak — the opposite: a shared
  account's collaborator currently can't see its budgets/goals/holdings,
  only its transactions. This is a **feature gap**, not a security bug —
  worth deciding on purpose (do you want sharing to extend to these
  tables too?) rather than fixing reactively.
- **Recipient could not previously remove themselves from an unwanted
  share** — only the owner could delete a share row. Fixed alongside
  #4 (see "recipients leave shares" policy) since it was directly
  adjacent to the ownership-verification fix.
- **Service-role client (`client.server.ts`)**: confirmed only ever
  imported by genuine server-only files (`share.functions.ts`, both of
  which are `createServerFn` handlers — these run exclusively on the
  server, their code is never sent to the browser). It is not reachable
  from any client-rendered component.
- **`rls_auto_enable()`**: flagged by Supabase's automated linter as
  "executable by anon", but it's an event-trigger function — Postgres
  never allows those to be called directly regardless of grants, so
  this was not actually exploitable. Revoked the grant anyway for
  hygiene/to silence the warning.
- **Admin/maintenance context** (service role, no end-user JWT) can
  still freely update any row — the new trigger only constrains real
  end-user sessions (`auth.uid() is null` is treated as trusted).

## Also fixed while in this area (not RLS, but adjacent)

- **`shareAccountByEmail` only searched the first 200 users** for a
  matching email (a hard `perPage: 200` with no pagination), so sharing
  silently failed to find anyone past the 200th signed-up user. Now
  pages through up to 50,000 users.
- **Sharing didn't check whether the recipient's email was confirmed.**
  Anyone can type in an email address they don't own during sign-up;
  without this check, sharing "with" that address would have (once
  Supabase actually delivers on confirmation) given access to someone
  who never proved they own that inbox. Now requires
  `email_confirmed_at` to be set.
- **`listAccountShares` listed all 200 users to find a handful of
  emails.** Switched to looking up only the specific shared user IDs.

## Also fixed: sharing extended to holdings and recurring_transactions

`budgets`, `goals`, `categories`, and `category_rules` have **no
`account_id` column at all** — they're purely personal concepts (a
budget or goal belongs to a person, not one bank account), so there's
genuinely nothing to extend there. That's correct design, not a gap.

`holdings` and `recurring_transactions` **do** have `account_id`, with
the exact same shape and the exact same theft/reassignment risk that
`transactions` had. Extended the identical pattern to both — a shared
"select" policy using `can_access_account`, insert/update requiring
`can_edit_account`, and the same guard-trigger protection against
moving a row into an account you don't control or re-attributing it to
yourself. Verified with the same style of adversarial test (viewer can
see but not edit, editor can edit legitimately but not steal, stranger
gets nothing). The three near-identical trigger functions were also
merged into one shared `tg_guard_account_scoped_update()`.

**Known remaining limitation (by design, not a bug):**
`postDueRecurringTransactions()` (in `src/lib/recurring.ts`) only posts
overdue recurring transactions for the *calling* user's own
`user_id`, even for a shared account. If only a collaborator ever logs
in, the account owner's overdue recurring transactions on that shared
account won't auto-post. Left as-is since "should a collaborator's
session be able to trigger posting on the owner's behalf" is a product
decision, not something to change silently as a security fix.

## Also fixed: the two directly-callable helper functions

`can_access_account` / `can_edit_account` were moved from `public` into
a new `private` schema (not exposed by PostgREST), the same pattern
already used for dl interiors' `has_role`. This closes the
`/rest/v1/rpc/can_access_account` / `can_edit_account` HTTP surface the
linter flagged, without touching any of the ten policies that use
them — Postgres policies reference functions by internal ID, not by
schema-qualified name, so moving schema doesn't require redefining any
policy, and the `EXECUTE` grant to `authenticated` (which RLS
evaluation itself depends on) is unaffected by the move. Verified
sharing still works correctly after the move.

## Left open — needs a dashboard click, not code

- **Leaked password protection disabled** (Supabase Auth setting,
  checks new passwords against HaveIBeenPwned) — no API/MCP tool
  covers Auth configuration for this project, same as dl interiors'
  equivalent finding. Authentication → Providers → Email, in the
  Supabase dashboard for this project.

## How this was tested

Every bug and every fix was verified with `DO $$ ... $$` blocks that:
created temporary throwaway users/accounts/transactions, switched role
to `authenticated` with a forged JWT claim for each test identity in
turn (`set_config('request.jwt.claims', ...)`), attempted the action,
and recorded the result — then deliberately raised an exception at the
end to roll back all of it, so no test data was ever actually
committed. This is the same technique to reach for if new sharing
features are added later: don't trust a policy until you've tried to
break it as the attacker, in a transaction you can roll back.

---

## npm audit / Dependabot triage

Same policy as dl interiors (see that repo's `docs/PITFALLS.md` entry
14): only fix what's a real runtime dependency risk, don't force
breaking changes for build-tool-only issues.

- Regenerating the lockfile away from Lovable's private registry (see
  commit history) already resolved 23 of GitHub's 24 original
  Dependabot findings.
- Ran `npm audit fix` (no `--force`) for the remaining ones with
  non-breaking fixes available.
- **Left as-is:** `undici` (moderate) and `ws` (high), both pulled in
  transitively via `miniflare`/`wrangler`/`@cloudflare/vite-plugin` —
  local dev-tooling only, never bundled into the deployed Worker.
  Fixing fully requires `--force`, which would bump `nitro` to a new
  beta version and risk the build pipeline, for a vulnerability that
  only affects someone running `wrangler dev` locally on their own
  machine. Revisit once Cloudflare/Nitro ship a non-beta fix.

## 2026-12-16: TanStack Start advisory (GHSA-qx66-fv34-fjm8)

`npm audit` reported 5 critical findings: a reflected XSS in TanStack Start server-function responses, fixed in react-start >= 1.168.60 / start-server-core >= 1.169.39. `@tanstack/react-start` is now pinned to `~1.168.60` (resolves to 1.168.61), which stays on the same minor line. Do **not** jump to `^1.170`: it is a breaking release (the build fails). Result: 0 critical; the remaining high findings are in build/dev tooling (wrangler, miniflare, vite plugin), not in the deployed code path. Also corrected the stale Supabase project id in `supabase/config.toml`.
