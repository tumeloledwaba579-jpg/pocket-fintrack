
CREATE TYPE public.share_permission AS ENUM ('view', 'edit');

CREATE TABLE public.account_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  shared_with_user_id uuid NOT NULL,
  permission public.share_permission NOT NULL DEFAULT 'view',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, shared_with_user_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_shares TO authenticated;
GRANT ALL ON public.account_shares TO service_role;

ALTER TABLE public.account_shares ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owners manage shares"
  ON public.account_shares FOR ALL TO authenticated
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "recipients view shares"
  ON public.account_shares FOR SELECT TO authenticated
  USING (auth.uid() = shared_with_user_id);

-- Helper: does the current user have access to an account (owner or share)?
CREATE OR REPLACE FUNCTION public.can_access_account(_account_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.accounts a WHERE a.id = _account_id AND a.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.account_shares s
    WHERE s.account_id = _account_id AND s.shared_with_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.can_edit_account(_account_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.accounts a WHERE a.id = _account_id AND a.user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.account_shares s
    WHERE s.account_id = _account_id
      AND s.shared_with_user_id = auth.uid()
      AND s.permission = 'edit'
  );
$$;

-- Extend accounts SELECT to recipients
CREATE POLICY "shared accounts select"
  ON public.accounts FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id OR EXISTS (
      SELECT 1 FROM public.account_shares s
      WHERE s.account_id = accounts.id AND s.shared_with_user_id = auth.uid()
    )
  );

-- Extend transactions SELECT to recipients
CREATE POLICY "shared txs select"
  ON public.transactions FOR SELECT TO authenticated
  USING (
    auth.uid() = user_id OR (
      account_id IS NOT NULL AND public.can_access_account(account_id)
    )
  );

-- Allow edit-permission recipients to insert/update transactions on shared accounts
CREATE POLICY "shared txs insert"
  ON public.transactions FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id AND (
      account_id IS NULL OR public.can_edit_account(account_id)
    )
  );

CREATE POLICY "shared txs update"
  ON public.transactions FOR UPDATE TO authenticated
  USING (
    auth.uid() = user_id OR (
      account_id IS NOT NULL AND public.can_edit_account(account_id)
    )
  );

CREATE INDEX idx_account_shares_recipient ON public.account_shares(shared_with_user_id);
CREATE INDEX idx_account_shares_account ON public.account_shares(account_id);
