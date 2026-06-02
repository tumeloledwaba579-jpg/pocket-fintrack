
create type public.recurrence_frequency as enum ('daily','weekly','monthly','yearly');

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  category_id uuid not null,
  amount numeric not null check (amount >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, category_id)
);
alter table public.budgets enable row level security;
create policy "own budgets all" on public.budgets for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null,
  target_amount numeric not null check (target_amount > 0),
  current_amount numeric not null default 0,
  target_date date,
  color text not null default '#3b6fa0',
  created_at timestamptz not null default now()
);
alter table public.goals enable row level security;
create policy "own goals all" on public.goals for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table public.recurring_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id uuid,
  category_id uuid,
  amount numeric not null,
  type public.category_kind not null default 'expense',
  description text not null,
  notes text,
  frequency public.recurrence_frequency not null default 'monthly',
  next_occurrence date not null default current_date,
  end_date date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.recurring_transactions enable row level security;
create policy "own recurring all" on public.recurring_transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
