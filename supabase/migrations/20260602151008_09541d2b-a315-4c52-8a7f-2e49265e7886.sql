ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS transfer_group_id uuid;
CREATE INDEX IF NOT EXISTS transactions_transfer_group_id_idx ON public.transactions(transfer_group_id);