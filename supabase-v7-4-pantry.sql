-- Mealz V7.4: the pantry
-- Run this once in Supabase > SQL Editor. Safe to run more than once.
-- It only adds things. Nothing is dropped, and no existing data is changed.
--
-- What it does:
--   1. grocery_builds, from version 7.2.2. This is the same table as in
--      supabase-v7-grocery-builds.sql, so this one file is all you need to run.
--   2. New table pantry_items: what is in the kitchen. Counted items have an
--      amount and a unit. Staples such as spices and oil are have, low or out.
--   3. Grocery items get a need_anyway column, for "I have it, but buy more".

-- 1. Grocery list builds ---------------------------------------------------------

create table if not exists public.grocery_builds (
  household_id uuid not null default public.current_household_id() references public.households(id) on delete cascade,
  week_start date not null,
  meals jsonb not null default '[]'::jsonb,
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (household_id, week_start)
);

drop trigger if exists grocery_builds_stamp on public.grocery_builds;
create trigger grocery_builds_stamp before insert or update on public.grocery_builds
  for each row execute function public.stamp_updated();

alter table public.grocery_builds enable row level security;

drop policy if exists "grocery_builds_household_all" on public.grocery_builds;
create policy "grocery_builds_household_all" on public.grocery_builds
  for all to authenticated
  using (household_id = public.current_household_id())
  with check (household_id = public.current_household_id());

grant select, insert, update, delete on public.grocery_builds to authenticated;

-- Live sync between phones, so both see the same "not on the list" count.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.grocery_builds; exception when duplicate_object then null; end;
  end if;
end $$;

-- 2. Pantry ----------------------------------------------------------------------

create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household_id() references public.households(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  category text not null default 'Pantry',
  kind text not null default 'count' check (kind in ('count', 'level')),
  level text check (level is null or level in ('have', 'low', 'out')),
  qty numeric check (qty is null or qty >= 0),
  unit text not null default '',
  updated_by uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check ((kind = 'level' and level is not null) or (kind = 'count' and qty is not null))
);

-- One row per grocery name, whatever the capital letters.
create unique index if not exists pantry_items_household_name_key on public.pantry_items (household_id, lower(name));

drop trigger if exists pantry_items_stamp on public.pantry_items;
create trigger pantry_items_stamp before insert or update on public.pantry_items
  for each row execute function public.stamp_updated();

alter table public.pantry_items enable row level security;

drop policy if exists "pantry_items_household_all" on public.pantry_items;
create policy "pantry_items_household_all" on public.pantry_items
  for all to authenticated
  using (household_id = public.current_household_id())
  with check (household_id = public.current_household_id());

grant select, insert, update, delete on public.pantry_items to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.pantry_items; exception when duplicate_object then null; end;
  end if;
end $$;

-- 3. Buy it anyway ---------------------------------------------------------------

alter table public.grocery_items add column if not exists need_anyway boolean not null default false;
