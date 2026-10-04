-- Security hardening from an RLS audit (see docs/SECURITY-AUDIT.md for
-- the full writeup, bugs 1 and the "recipients leave shares" item).

-- Transactions: a trigger, because RLS's WITH CHECK cannot see the
-- OLD row, only the proposed NEW one — there's no other way to stop
-- "move this row I can currently reach into a different account" or
-- "change whose transaction this is" from a plain policy.
create or replace function public.tg_transactions_guard_update()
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

-- Let a recipient remove themselves from a share they didn't ask for
-- (previously only the owner could delete a share row).
drop policy if exists "recipients leave shares" on public.account_shares;
create policy "recipients leave shares" on public.account_shares
  for delete to authenticated
  using (auth.uid() = shared_with_user_id);

-- Hygiene: rls_auto_enable() is an event-trigger function (auto-enables
-- RLS on any newly created public table as a safety net). Postgres
-- never allows event-trigger functions to be invoked directly
-- regardless of grants, so this was a false-positive-ish linter
-- warning — but there's no reason for it to be reachable through the
-- API surface either.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
