-- Extends account sharing to holdings and recurring_transactions (the only
-- other two tables with an account_id column — budgets/goals/categories/
-- category_rules are purely personal with no account_id at all, so sharing
-- doesn't apply to them). Also moves can_access_account/can_edit_account
-- out of the publicly-callable API surface. See docs/SECURITY-AUDIT.md.

-- Generalizes the transactions-only guard trigger so holdings and
-- recurring_transactions can reuse it instead of three near-duplicate copies.
create or replace function public.tg_guard_account_scoped_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new; -- trusted server/admin/maintenance context
  end if;

  if new.user_id is distinct from old.user_id then
    raise exception '% .user_id cannot be changed', tg_table_name;
  end if;

  if new.account_id is distinct from old.account_id and auth.uid() <> old.user_id then
    raise exception 'Only the person who created this row can move it to a different account';
  end if;

  return new;
end;
$$;

drop trigger if exists transactions_guard_update on public.transactions;
create trigger transactions_guard_update
  before update on public.transactions
  for each row execute function public.tg_guard_account_scoped_update();
drop function if exists public.tg_transactions_guard_update();

-- ---------- holdings ----------
drop policy if exists "own holdings all" on public.holdings;
create policy "own holdings all" on public.holdings
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and (account_id is null or public.can_edit_account(account_id)));

create policy "shared holdings select" on public.holdings
  for select to authenticated
  using (auth.uid() = user_id or (account_id is not null and public.can_access_account(account_id)));

create policy "shared holdings insert" on public.holdings
  for insert to authenticated
  with check (auth.uid() = user_id and (account_id is null or public.can_edit_account(account_id)));

create policy "shared holdings update" on public.holdings
  for update to authenticated
  using (auth.uid() = user_id or (account_id is not null and public.can_edit_account(account_id)))
  with check (
    (account_id is null and auth.uid() = user_id)
    or (account_id is not null and public.can_edit_account(account_id))
  );

drop trigger if exists holdings_guard_update on public.holdings;
create trigger holdings_guard_update
  before update on public.holdings
  for each row execute function public.tg_guard_account_scoped_update();

-- ---------- recurring_transactions ----------
drop policy if exists "own recurring all" on public.recurring_transactions;
create policy "own recurring all" on public.recurring_transactions
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and (account_id is null or public.can_edit_account(account_id)));

create policy "shared recurring select" on public.recurring_transactions
  for select to authenticated
  using (auth.uid() = user_id or (account_id is not null and public.can_access_account(account_id)));

create policy "shared recurring insert" on public.recurring_transactions
  for insert to authenticated
  with check (auth.uid() = user_id and (account_id is null or public.can_edit_account(account_id)));

create policy "shared recurring update" on public.recurring_transactions
  for update to authenticated
  using (auth.uid() = user_id or (account_id is not null and public.can_edit_account(account_id)))
  with check (
    (account_id is null and auth.uid() = user_id)
    or (account_id is not null and public.can_edit_account(account_id))
  );

drop trigger if exists recurring_guard_update on public.recurring_transactions;
create trigger recurring_guard_update
  before update on public.recurring_transactions
  for each row execute function public.tg_guard_account_scoped_update();

-- ---------- move permission-check helpers out of the public API surface ----------
-- Moving schema does not break existing policies (they reference the function
-- by OID, not by schema-qualified name) and does not affect the EXECUTE grant
-- to `authenticated` that RLS evaluation itself relies on.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

alter function public.can_access_account(uuid) set schema private;
alter function public.can_edit_account(uuid) set schema private;
