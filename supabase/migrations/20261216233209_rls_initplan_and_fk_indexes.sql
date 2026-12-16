-- RLS performance: evaluate auth.uid() once per query instead of once per row.
-- Behaviour is identical: every policy keeps its name, command, roles and logic;
-- only `auth.uid()` becomes `(select auth.uid())`. See Supabase lint 0003_auth_rls_initplan.
-- Also adds indexes on foreign keys flagged by lint 0001_unindexed_foreign_keys.

alter policy "owners manage shares" on public.account_shares
  using ((((select auth.uid()) = owner_id) AND (EXISTS ( SELECT 1 FROM accounts a WHERE ((a.id = account_shares.account_id) AND (a.user_id = account_shares.owner_id))))))
  with check ((((select auth.uid()) = owner_id) AND (EXISTS ( SELECT 1 FROM accounts a WHERE ((a.id = account_shares.account_id) AND (a.user_id = account_shares.owner_id))))));

alter policy "recipients leave shares" on public.account_shares
  using (((select auth.uid()) = shared_with_user_id));

alter policy "recipients view shares" on public.account_shares
  using (((select auth.uid()) = shared_with_user_id));

alter policy "own accounts all" on public.accounts
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

alter policy "shared accounts select" on public.accounts
  using ((((select auth.uid()) = user_id) OR private.can_access_account(id)));

alter policy "own budgets all" on public.budgets
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

alter policy "own categories all" on public.categories
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

alter policy "own rules all" on public.category_rules
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

alter policy "own goals all" on public.goals
  using (((select auth.uid()) = user_id))
  with check (((select auth.uid()) = user_id));

alter policy "own holdings all" on public.holdings
  using (((select auth.uid()) = user_id))
  with check ((((select auth.uid()) = user_id) AND ((account_id IS NULL) OR private.can_edit_account(account_id))));

alter policy "shared holdings insert" on public.holdings
  with check ((((select auth.uid()) = user_id) AND ((account_id IS NULL) OR private.can_edit_account(account_id))));

alter policy "shared holdings select" on public.holdings
  using ((((select auth.uid()) = user_id) OR ((account_id IS NOT NULL) AND private.can_access_account(account_id))));

alter policy "shared holdings update" on public.holdings
  using ((((select auth.uid()) = user_id) OR ((account_id IS NOT NULL) AND private.can_edit_account(account_id))))
  with check ((((account_id IS NULL) AND ((select auth.uid()) = user_id)) OR ((account_id IS NOT NULL) AND private.can_edit_account(account_id))));

alter policy "own profile insert" on public.profiles
  with check (((select auth.uid()) = id));

alter policy "own profile select" on public.profiles
  using (((select auth.uid()) = id));

alter policy "own profile update" on public.profiles
  using (((select auth.uid()) = id));

alter policy "own recurring all" on public.recurring_transactions
  using (((select auth.uid()) = user_id))
  with check ((((select auth.uid()) = user_id) AND ((account_id IS NULL) OR private.can_edit_account(account_id))));

alter policy "shared recurring insert" on public.recurring_transactions
  with check ((((select auth.uid()) = user_id) AND ((account_id IS NULL) OR private.can_edit_account(account_id))));

alter policy "shared recurring select" on public.recurring_transactions
  using ((((select auth.uid()) = user_id) OR ((account_id IS NOT NULL) AND private.can_access_account(account_id))));

alter policy "shared recurring update" on public.recurring_transactions
  using ((((select auth.uid()) = user_id) OR ((account_id IS NOT NULL) AND private.can_edit_account(account_id))))
  with check ((((account_id IS NULL) AND ((select auth.uid()) = user_id)) OR ((account_id IS NOT NULL) AND private.can_edit_account(account_id))));

alter policy "own tx all" on public.transactions
  using (((select auth.uid()) = user_id))
  with check ((((select auth.uid()) = user_id) AND ((account_id IS NULL) OR private.can_edit_account(account_id))));

alter policy "shared txs insert" on public.transactions
  with check ((((select auth.uid()) = user_id) AND ((account_id IS NULL) OR private.can_edit_account(account_id))));

alter policy "shared txs select" on public.transactions
  using ((((select auth.uid()) = user_id) OR ((account_id IS NOT NULL) AND private.can_access_account(account_id))));

alter policy "shared txs update" on public.transactions
  using ((((select auth.uid()) = user_id) OR ((account_id IS NOT NULL) AND private.can_edit_account(account_id))))
  with check ((((account_id IS NULL) AND ((select auth.uid()) = user_id)) OR ((account_id IS NOT NULL) AND private.can_edit_account(account_id))));

create index if not exists account_shares_owner_id_idx on public.account_shares (owner_id);
create index if not exists accounts_user_id_idx on public.accounts (user_id);
create index if not exists categories_user_id_idx on public.categories (user_id);
create index if not exists transactions_account_id_idx on public.transactions (account_id);
create index if not exists transactions_category_id_idx on public.transactions (category_id);
