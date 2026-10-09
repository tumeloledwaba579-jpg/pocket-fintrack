-- First-run setup wizard answers. Every column is nullable / defaulted because
-- every wizard question is skippable. setup_completed_at is set whether the
-- user answered or skipped, so the wizard only auto-shows once.
alter table public.profiles
  add column if not exists primary_goal text check (primary_goal is null or primary_goal in ('spending','budget','savings','investing','tax')),
  add column if not exists country text check (country is null or char_length(country) = 2),
  add column if not exists banks text[] not null default '{}' check (cardinality(banks) <= 12),
  add column if not exists pay_pattern text check (pay_pattern is null or pay_pattern in ('monthly','weekly','irregular')),
  add column if not exists pay_day smallint check (pay_day is null or pay_day between 1 and 31),
  add column if not exists shares_finances boolean,
  add column if not exists setup_completed_at timestamptz;

update public.profiles set setup_completed_at = onboarding_completed_at
 where setup_completed_at is null and onboarding_completed_at is not null;
