-- Draft for the disposable test cluster, not a production migration.
create table public.soft_demo_memberships (
  user_id uuid not null references auth.users(id),
  office_id uuid not null,
  primary key (user_id, office_id)
);
create table public.soft_demo_bookings (
  office_id uuid not null,
  reference text not null check (reference = btrim(reference) and char_length(reference) between 1 and 64),
  headcount smallint not null check (headcount between 1 and 99),
  return_due date not null,
  primary key (office_id, reference)
);
alter table public.soft_demo_memberships enable row level security;
alter table public.soft_demo_bookings enable row level security;
revoke all on table public.soft_demo_memberships, public.soft_demo_bookings from public, anon, authenticated;
grant select on table public.soft_demo_memberships, public.soft_demo_bookings to authenticated;
grant update (headcount) on table public.soft_demo_bookings to authenticated;

create policy soft_read_own_memberships on public.soft_demo_memberships
  for select to authenticated using (user_id = (select auth.uid()));
create policy soft_read_office_booking on public.soft_demo_bookings
  for select to authenticated using (exists (
    select 1 from public.soft_demo_memberships m
    where m.user_id = (select auth.uid()) and m.office_id = soft_demo_bookings.office_id
  ));
create policy soft_edit_office_booking on public.soft_demo_bookings
  for update to authenticated using (exists (
    select 1 from public.soft_demo_memberships m
    where m.user_id = (select auth.uid()) and m.office_id = soft_demo_bookings.office_id
  ))
  with check (exists (
    select 1 from public.soft_demo_memberships m
    where m.user_id = (select auth.uid()) and m.office_id = soft_demo_bookings.office_id
  ));
