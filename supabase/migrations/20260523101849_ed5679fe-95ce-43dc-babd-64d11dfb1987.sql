
-- Profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  currency text not null default 'USD',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "own profile select" on public.profiles for select using (auth.uid() = id);
create policy "own profile update" on public.profiles for update using (auth.uid() = id);
create policy "own profile insert" on public.profiles for insert with check (auth.uid() = id);

-- Accounts
create type public.account_type as enum ('checking','savings','credit','cash','investment');
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type public.account_type not null default 'checking',
  starting_balance numeric(14,2) not null default 0,
  currency text not null default 'USD',
  created_at timestamptz not null default now()
);
alter table public.accounts enable row level security;
create policy "own accounts all" on public.accounts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Categories
create type public.category_kind as enum ('income','expense');
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  kind public.category_kind not null default 'expense',
  color text not null default '#3b6fa0',
  icon text,
  created_at timestamptz not null default now()
);
alter table public.categories enable row level security;
create policy "own categories all" on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Transactions
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid references public.accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  amount numeric(14,2) not null,
  type public.category_kind not null default 'expense',
  description text not null,
  notes text,
  occurred_on date not null default current_date,
  created_at timestamptz not null default now()
);
alter table public.transactions enable row level security;
create policy "own tx all" on public.transactions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create index transactions_user_date on public.transactions(user_id, occurred_on desc);
create index transactions_user_cat on public.transactions(user_id, category_id);

-- Auto-create profile + seed categories on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''));

  insert into public.categories (user_id, name, kind, color, icon) values
    (new.id, 'Salary', 'income', '#0d7a5f', 'wallet'),
    (new.id, 'Freelance', 'income', '#3b6fa0', 'briefcase'),
    (new.id, 'Investments', 'income', '#c9a84c', 'trending-up'),
    (new.id, 'Groceries', 'expense', '#1e3a5f', 'shopping-cart'),
    (new.id, 'Dining', 'expense', '#c14a4a', 'utensils'),
    (new.id, 'Transport', 'expense', '#3b6fa0', 'car'),
    (new.id, 'Housing', 'expense', '#0f1b3d', 'home'),
    (new.id, 'Utilities', 'expense', '#5a7ca8', 'zap'),
    (new.id, 'Entertainment', 'expense', '#7d5ba6', 'music'),
    (new.id, 'Health', 'expense', '#0d7a5f', 'heart'),
    (new.id, 'Shopping', 'expense', '#c9a84c', 'shopping-bag'),
    (new.id, 'Other', 'expense', '#94a3b8', 'more-horizontal');

  insert into public.accounts (user_id, name, type, starting_balance)
  values (new.id, 'Main Account', 'checking', 0);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
