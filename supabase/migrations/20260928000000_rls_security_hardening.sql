-- Security hardening from an RLS audit. Three real bugs were found and
-- verified with adversarial tests (see docs/SECURITY-AUDIT.md for the
-- full writeup and test results):
--
-- 1. A collaborator with 'edit' access to a shared account could move
--    someone else's transaction into an account they own privately, or
--    re-attribute (user_id) someone else's transaction to themselves.
-- 2. account_shares/accounts had a circular RLS dependency ("infinite
--    recursion detected in policy") once account_shares was locked down
--    to verify real ownership.
-- 3. Any authenticated user — including a stranger with no share at all,
--    or a recipient with only 'view' access — could INSERT a transaction
--    directly into someone else's account, because the original "own tx
--    all" policy only checked user_id, never account_id.
--
-- This file captures what was applied directly to the database during
-- the audit, so a fresh environment (or a rebuilt database) gets the
-- same protections.

-- ---------------------------------------------------------------------
-- 1) Transactions: a trigger, because RLS's WITH CHECK cannot see the
--    OLD row, only the proposed NEW one — there's no other way to stop
--    "move this row I can currently reach into a different account" or
--    "change whose transaction this is" from a plain policy.
-- ---------------------------------------------------------------------
create or replace function public.tg_transactions_guard_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- No end-user identity (service role, SQL editor, migrations) = trusted
  -- maintenance context; only constrain real end-user sessions.
  if auth.uid() is null then
    return new;
  end if;

  if new.user_id is distinct from old.user_id then
    raise exception 'transactions.user_id cannot be changed';
  end if;

  if new.account_id is distinct from old.account_id and auth.uid() <> old.user_id then
    raise exception 'Only the person who created a transaction can move it to a different account';
  end if;

  return new;
end;
$$;

drop trigger if exists transactions_guard_update on public.transactions;
create trigger transactions_guard_update
  before update on public.transactions
  for each row execute function public.tg_transactions_guard_update();

-- ---------------------------------------------------------------------
-- 2) account_shares: capture the "owners manage shares" hardening (was
--    already live in the database, not previously in any migration —
--    confirms the account_id really belongs to the claimed owner_id),
--    plus let a recipient remove themselves from a share they didn't
--    ask for (previously only the owner could delete a share row).
-- ---------------------------------------------------------------------
drop policy if exists "owners manage shares" on public.account_shares;
create policy "owners manage shares" on public.account_shares
  for all to authenticated
  using (
    auth.uid() = owner_id
    and exists (select 1 from public.accounts a where a.id = account_shares.account_id and a.user_id = account_shares.owner_id)
  )
  with check (
    auth.uid() = owner_id
    and exists (select 1 from public.accounts a where a.id = account_shares.account_id and a.user_id = account_shares.owner_id)
  );

drop policy if exists "recipients leave shares" on public.account_shares;
create policy "recipients leave shares" on public.account_shares
  for delete to authenticated
  using (auth.uid() = shared_with_user_id);

-- ---------------------------------------------------------------------
-- 3) accounts: route the shared-select check through the existing
--    can_access_account() helper instead of an inline subquery on
--    account_shares. The inline version and account_shares' own
--    (hardened) policy above ended up referencing each other, which
--    Postgres reports as "infinite recursion detected in policy".
-- ---------------------------------------------------------------------
drop policy if exists "shared accounts select" on public.accounts;
create policy "shared accounts select" on public.accounts
  for select to authenticated
  using (auth.uid() = user_id or public.can_access_account(id));

-- ---------------------------------------------------------------------
-- 4) transactions: writes must land in an account the writer can
--    actually edit. Previously "own tx all" only checked
--    "auth.uid() = user_id", so ANY authenticated user — including a
--    stranger, or a recipient with only 'view' access — could insert a
--    transaction directly into someone else's account.
-- ---------------------------------------------------------------------
drop policy if exists "own tx all" on public.transactions;
create policy "own tx all" on public.transactions
  for all to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (account_id is null or public.can_edit_account(account_id))
  );

-- The UPDATE policy previously had no explicit WITH CHECK, so it
-- inherited USING — whose "auth.uid() = user_id" branch let a creator
-- move their own row into literally any account_id, including one they
-- have no access to at all. (The trigger above also blocks this for
-- belt-and-braces, but the policy should be correct on its own too.)
drop policy if exists "shared txs update" on public.transactions;
create policy "shared txs update" on public.transactions
  for update to authenticated
  using (
    auth.uid() = user_id
    or (account_id is not null and public.can_edit_account(account_id))
  )
  with check (
    (account_id is null and auth.uid() = user_id)
    or (account_id is not null and public.can_edit_account(account_id))
  );

-- ---------------------------------------------------------------------
-- 5) Hygiene: rls_auto_enable() is an event-trigger function (it
--    auto-enables RLS on any newly created public table as a safety
--    net). Postgres never allows event-trigger functions to be invoked
--    directly regardless of grants, so this was a false-positive-ish
--    linter warning — but there's no reason for it to be reachable
--    through the API surface either.
-- ---------------------------------------------------------------------
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
