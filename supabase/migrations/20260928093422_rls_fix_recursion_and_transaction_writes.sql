-- Security hardening from an RLS audit (see docs/SECURITY-AUDIT.md,
-- bugs 2, 3 and 4).

-- accounts <-> account_shares infinite recursion. "shared accounts
-- select" queried account_shares inline, while account_shares' own
-- (hardened) policy queries accounts inline. Each policy's evaluation
-- expanded into the other -> "infinite recursion detected in policy".
-- Routing through the existing can_access_account() SECURITY DEFINER
-- helper instead breaks the cycle.
drop policy if exists "shared accounts select" on public.accounts;
create policy "shared accounts select" on public.accounts
  for select to authenticated
  using (auth.uid() = user_id or public.can_access_account(id));

-- account_shares "owners manage shares" never verified owner_id
-- actually owns the named account_id — anyone could self-declare
-- ownership of someone else's account and insert a share for it.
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

-- transactions: writes must land in an account the writer may actually
-- edit. Previously "own tx all" only checked user_id, so ANY
-- authenticated user — including a stranger, or a recipient with only
-- 'view' access — could insert a transaction directly into someone
-- else's account.
drop policy if exists "own tx all" on public.transactions;
create policy "own tx all" on public.transactions
  for all to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (account_id is null or public.can_edit_account(account_id))
  );

-- The UPDATE policy had no explicit WITH CHECK, so it inherited USING —
-- whose "auth.uid() = user_id" branch let a creator move their own row
-- into literally any account_id, including one they have no access to
-- at all. (The trigger from the prior migration also blocks this for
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
