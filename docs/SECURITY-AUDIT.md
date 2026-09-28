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

## Left as-is, lower priority

- **`can_access_account` / `can_edit_account` are callable directly**
  via `/rest/v1/rpc/...` by any authenticated user (flagged by
  Supabase's linter). Unlike `rls_auto_enable`, these genuinely can be
  called this way. The practical risk is low — they only return a
  boolean and require already knowing a target account's UUID — but
  the cleaner fix is moving them into a non-exposed `private` schema
  (the same pattern used for dl interiors' `has_role`) while keeping
  their `EXECUTE` grant intact for `authenticated` (RLS policies
  evaluate as the querying role, so revoking `EXECUTE` outright would
  break sharing entirely, not just close the RPC). Not done yet since
  it requires re-pointing every policy that references them, and this
  audit already touched this exact area twice today (see recursion bug
  #3) — worth doing as its own careful, isolated change.
- **Leaked password protection disabled** (Supabase Auth setting) —
  same low-urgency item as dl interiors' equivalent finding.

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
