alter table public.service_email_events add column if not exists idempotency_key text;

create table if not exists public.service_email_quota_reservations (
  actor_user_id text not null,
  idempotency_key text not null,
  recipient_count integer not null check (recipient_count > 0),
  status text not null check (status in ('reserved', 'confirmed', 'rejected', 'uncertain')),
  message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (actor_user_id, idempotency_key)
);

alter table public.service_email_quota_reservations enable row level security;
drop policy if exists service_email_quota_reservations_service_only on public.service_email_quota_reservations;
create policy service_email_quota_reservations_service_only
  on public.service_email_quota_reservations for all
  using (auth.role() = 'service_role') with check (auth.role() = 'service_role');

create or replace function public.reserve_service_email_recipients(
  p_actor_user_id text, p_idempotency_key text, p_recipient_count integer, p_daily_limit integer
)
returns table(status text, remaining integer, message_id text)
language plpgsql security invoker set search_path = public
as $$
declare
  existing public.service_email_quota_reservations%rowtype;
  used_count bigint;
begin
  if p_actor_user_id is null or length(trim(p_actor_user_id)) = 0
     or p_idempotency_key is null or length(trim(p_idempotency_key)) = 0
     or p_recipient_count < 1 or p_daily_limit < 1 then
    raise exception 'invalid email quota reservation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor_user_id, 0));
  select * into existing from public.service_email_quota_reservations r
    where r.actor_user_id = p_actor_user_id and r.idempotency_key = p_idempotency_key;
  if found then
    if existing.recipient_count <> p_recipient_count then
      raise exception 'email idempotency key recipient mismatch';
    end if;
    if existing.status = 'confirmed' then
      return query select 'already_confirmed'::text, 0, existing.message_id;
    elsif existing.status = 'uncertain'
      and existing.updated_at >= now() - interval '24 hours' then
      update public.service_email_quota_reservations r
        set status = 'reserved', updated_at = now()
        where r.actor_user_id = p_actor_user_id and r.idempotency_key = p_idempotency_key;
      return query select 'reserved'::text, 0, null::text;
    else
      return query select 'in_progress'::text, 0, null::text;
    end if;
    return;
  end if;
  select coalesce((select sum(e.recipient_count)::bigint from public.service_email_events e
    where e.actor_user_id = p_actor_user_id and e.created_at >= now() - interval '24 hours'
      and e.status = 'sent' and e.idempotency_key is null), 0) + coalesce((
    select sum(r.recipient_count)::bigint from public.service_email_quota_reservations r
    where r.actor_user_id = p_actor_user_id and r.created_at >= now() - interval '24 hours'
      and r.status in ('reserved', 'confirmed', 'uncertain')), 0) into used_count;
  if used_count + p_recipient_count > p_daily_limit then
    return query select 'quota_exceeded'::text,
      greatest(0, p_daily_limit - used_count)::integer, null::text;
    return;
  end if;
  insert into public.service_email_quota_reservations
    (actor_user_id, idempotency_key, recipient_count, status)
  values (p_actor_user_id, p_idempotency_key, p_recipient_count, 'reserved');
  return query select 'reserved'::text,
    greatest(0, p_daily_limit - used_count - p_recipient_count)::integer, null::text;
end;
$$;

create or replace function public.finish_service_email_reservation(
  p_actor_user_id text, p_idempotency_key text, p_status text, p_message_id text default null
)
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  if p_status not in ('confirmed', 'rejected', 'uncertain') then
    raise exception 'invalid email quota reservation status';
  end if;
  update public.service_email_quota_reservations
  set status = p_status, message_id = p_message_id, updated_at = now()
  where actor_user_id = p_actor_user_id and idempotency_key = p_idempotency_key
    and status in ('reserved', 'uncertain');
  if not found then raise exception 'email quota reservation not found or already finalized'; end if;
end;
$$;

revoke all on function public.reserve_service_email_recipients(text, text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.finish_service_email_reservation(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.reserve_service_email_recipients(text, text, integer, integer) to service_role;
grant execute on function public.finish_service_email_reservation(text, text, text, text) to service_role;
