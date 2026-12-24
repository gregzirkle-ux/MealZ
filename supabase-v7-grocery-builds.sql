-- Mealz V7.2.2: Build, Add New Meals and Rebuild for the grocery list
-- Run this once in Supabase > SQL Editor before deploying the 7.2.2 app files.
-- Safe to run more than once. It only adds one table. Nothing is dropped or changed.
--
-- What it does:
--   New table grocery_builds holds one row per household per week. The row
--   lists the cook nights that are already on that week's grocery list
--   (date, recipe and servings). The app compares it with the plan to show
--   "2 dinners not on the list" and to add only the new dinners.
--
-- If the app files go live before this is run, Mealz still works the old way:
-- one Build button that remakes the whole list.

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
