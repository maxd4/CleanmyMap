-- PURPOSE: keep daily report export counts independent by format and atomically reserve/release each slot.
-- CALLER: authenticated report routes through the server-only service role.
-- AUTHORIZATION_BOUNDARY: route resolves the actor and role; RPC execution and table access are service_role only.
-- IDEMPOTENCY: release is reservation-id scoped and repeated calls are no-ops after the first deletion.
-- ATOMICITY: bucket count and reservation row change in the same PostgreSQL transaction.
-- FAILURE_BEHAVIOR: invalid arguments raise; exhausted quotas return allowed=false without changing the count.
-- SEARCH_PATH: public, pg_catalog. GRANTS: execute only to service_role.
-- Existing rows represent consumed daily exports and stay in the PDF bucket.
alter table public.report_generation_daily_quota
  add column if not exists export_format text not null default 'pdf';

alter table public.report_generation_daily_quota
  drop constraint if exists report_generation_daily_quota_pkey;
alter table public.report_generation_daily_quota
  add constraint report_generation_daily_quota_pkey
    primary key (user_id, quota_day, export_format);

alter table public.report_generation_daily_quota
  drop constraint if exists report_generation_daily_quota_export_count_check;
alter table public.report_generation_daily_quota
  add constraint report_generation_daily_quota_export_count_check
    check (export_count between 0 and 10);
alter table public.report_generation_daily_quota
  add constraint report_generation_daily_quota_export_format_check
    check (export_format in ('pdf', 'markdown', 'csv'));

create table if not exists public.report_generation_daily_quota_reservations (
  reservation_id uuid primary key,
  user_id text not null,
  quota_day date not null,
  export_format text not null check (export_format in ('pdf', 'markdown', 'csv')),
  legacy_reservation boolean not null default false,
  reserved_at timestamptz not null default now(),
  constraint report_generation_daily_quota_reservations_bucket_fkey
    foreign key (user_id, quota_day, export_format)
    references public.report_generation_daily_quota (user_id, quota_day, export_format)
    on delete cascade
);
create index if not exists report_generation_daily_quota_reservations_legacy_idx
  on public.report_generation_daily_quota_reservations (user_id, quota_day, reserved_at)
  where legacy_reservation;

alter table public.report_generation_daily_quota_reservations enable row level security;
drop policy if exists "report generation quota reservations service only"
  on public.report_generation_daily_quota_reservations;
create policy "report generation quota reservations service only"
  on public.report_generation_daily_quota_reservations
  for all
  using ((select auth.role()) = 'service_role')
  with check ((select auth.role()) = 'service_role');
revoke all on table public.report_generation_daily_quota_reservations
  from public, anon, authenticated;
grant select, insert, update, delete
  on table public.report_generation_daily_quota_reservations to service_role;

create or replace function public.reserve_report_export_daily_quota(
  p_user_id text,
  p_export_format text,
  p_daily_limit integer,
  p_reservation_id uuid
)
returns table(allowed boolean, quota_day date, remaining integer)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  current_quota_day date := (statement_timestamp() at time zone 'Europe/Paris')::date;
  current_export_count integer;
begin
  if nullif(trim(p_user_id), '') is null then
    raise exception 'user id is required';
  end if;
  if p_export_format is null or p_export_format not in ('pdf', 'markdown', 'csv') then
    raise exception 'unsupported report export format';
  end if;
  if p_daily_limit < 1 or p_daily_limit > 10 then
    raise exception 'invalid report export daily limit';
  end if;
  if p_reservation_id is null then
    raise exception 'reservation id is required';
  end if;

  insert into public.report_generation_daily_quota (
    user_id, quota_day, export_format, export_count
  ) values (
    trim(p_user_id), current_quota_day, p_export_format, 0
  ) on conflict on constraint report_generation_daily_quota_pkey do nothing;

  update public.report_generation_daily_quota quota
  set export_count = quota.export_count + 1
  where quota.user_id = trim(p_user_id)
    and quota.quota_day = current_quota_day
    and quota.export_format = p_export_format
    and quota.export_count < p_daily_limit
  returning quota.export_count into current_export_count;

  if found then
    insert into public.report_generation_daily_quota_reservations (
      reservation_id, user_id, quota_day, export_format
    ) values (
      p_reservation_id, trim(p_user_id), current_quota_day, p_export_format
    );
    return query select true, current_quota_day, p_daily_limit - current_export_count;
    return;
  end if;

  select quota.export_count into current_export_count
  from public.report_generation_daily_quota quota
  where quota.user_id = trim(p_user_id)
    and quota.quota_day = current_quota_day
    and quota.export_format = p_export_format;
  return query select false, current_quota_day, greatest(p_daily_limit - coalesce(current_export_count, 0), 0);
end;
$$;

create or replace function public.release_report_export_daily_quota(
  p_user_id text,
  p_export_format text,
  p_reservation_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  released_day date;
begin
  delete from public.report_generation_daily_quota_reservations reservation
  where reservation.reservation_id = p_reservation_id
    and reservation.user_id = trim(p_user_id)
    and reservation.export_format = p_export_format
  returning reservation.quota_day into released_day;

  if not found then
    return;
  end if;

  update public.report_generation_daily_quota quota
  set export_count = greatest(quota.export_count - 1, 0)
  where quota.user_id = trim(p_user_id)
    and quota.quota_day = released_day
    and quota.export_format = p_export_format;
end;
$$;

-- Preserve the published single-PDF RPC surface for older server instances.
create or replace function public.reserve_report_generation_daily_quota(p_user_id text)
returns table(allowed boolean, quota_day date)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  reservation_result record;
  legacy_reservation_id uuid := gen_random_uuid();
begin
  select * into reservation_result
  from public.reserve_report_export_daily_quota(
    p_user_id, 'pdf', 1, legacy_reservation_id
  );
  if reservation_result.allowed then
    update public.report_generation_daily_quota_reservations
    set legacy_reservation = true
    where reservation_id = legacy_reservation_id;
  end if;
  return query select reservation_result.allowed, reservation_result.quota_day;
end;
$$;

-- Legacy callers identify their reservation by person/day; remove only one PDF slot.
create or replace function public.release_report_generation_daily_quota(
  p_user_id text,
  p_quota_day date
)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  released_reservation uuid;
begin
  select reservation.reservation_id into released_reservation
  from public.report_generation_daily_quota_reservations reservation
  where reservation.user_id = trim(p_user_id)
    and reservation.quota_day = p_quota_day
    and reservation.export_format = 'pdf'
    and reservation.legacy_reservation
  order by reservation.reserved_at, reservation.reservation_id
  limit 1;

  if released_reservation is not null then
    perform public.release_report_export_daily_quota(
      p_user_id, 'pdf', released_reservation
    );
  end if;
end;
$$;

revoke all on function public.reserve_report_export_daily_quota(text, text, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_report_export_daily_quota(text, text, integer, uuid)
  to service_role;
revoke all on function public.release_report_export_daily_quota(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.release_report_export_daily_quota(text, text, uuid)
  to service_role;
revoke all on function public.reserve_report_generation_daily_quota(text)
  from public, anon, authenticated;
grant execute on function public.reserve_report_generation_daily_quota(text)
  to service_role;
revoke all on function public.release_report_generation_daily_quota(text, date)
  from public, anon, authenticated;
grant execute on function public.release_report_generation_daily_quota(text, date)
  to service_role;
