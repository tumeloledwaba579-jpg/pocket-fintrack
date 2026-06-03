-- Restrict RLS policies to authenticated role only

-- transactions
ALTER POLICY "own tx all" ON public.transactions TO authenticated;

-- accounts
ALTER POLICY "own accounts all" ON public.accounts TO authenticated;

-- budgets
ALTER POLICY "own budgets all" ON public.budgets TO authenticated;

-- categories
ALTER POLICY "own categories all" ON public.categories TO authenticated;

-- goals
ALTER POLICY "own goals all" ON public.goals TO authenticated;

-- holdings
ALTER POLICY "own holdings all" ON public.holdings TO authenticated;

-- recurring_transactions
ALTER POLICY "own recurring all" ON public.recurring_transactions TO authenticated;

-- profiles
ALTER POLICY "own profile insert" ON public.profiles TO authenticated;
ALTER POLICY "own profile select" ON public.profiles TO authenticated;
ALTER POLICY "own profile update" ON public.profiles TO authenticated;

-- Lock down SECURITY DEFINER helpers: revoke from anon/public, keep authenticated
REVOKE EXECUTE ON FUNCTION public.can_access_account(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_edit_account(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.can_access_account(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_account(uuid) TO authenticated;
