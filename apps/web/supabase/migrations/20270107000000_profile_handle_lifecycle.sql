-- PURPOSE: Make public handle changes atomic, rate-limited, and server-owned.
-- CALLER: PATCH /api/users/profile/handle authenticates with Clerk and invokes
--   change_profile_handle through the server-only service-role client.
-- AUTHORIZATION_BOUNDARY: authenticated may read handles but cannot INSERT or
--   UPDATE the handle column; only service_role can execute the mutation RPC.
-- IDEMPOTENCY: Repeating the current handle returns unchanged without moving
--   either transition timestamp or consuming the seven-day interval.
-- ATOMICITY: Profile row lock, account-erasure advisory lock, sorted per-handle
--   advisory locks, reservation check, and handle/display-name update share one
--   PostgreSQL transaction.
-- FAILURE_BEHAVIOR: Invalid, unavailable, rate-limited, and frozen-account
--   outcomes have distinct SQLSTATEs; all failures roll back without mutation.
-- SEARCH_PATH: SECURITY DEFINER functions use pg_catalog, public; objects are
--   schema-qualified.
-- RETENTION: Only the current and immediately previous handle are stored.

begin;

alter table public.profiles
  add column handle_changed_at timestamptz,
  add column previous_handle text,
  add column previous_handle_expires_at timestamptz;

alter table public.profiles
  drop constraint profiles_handle_format_check,
  add constraint profiles_handle_format_check
    check (
      handle is null
      or (
        char_length(handle) between 3 and 30
        and handle collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
      )
    ),
  add constraint profiles_previous_handle_format_check
    check (
      previous_handle is null
      or (
        char_length(previous_handle) between 3 and 30
        and previous_handle collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
        and previous_handle <> all (array[
          'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
        ]::text[])
      )
    ),
  add constraint profiles_previous_handle_expiry_pair
    check ((previous_handle is null) = (previous_handle_expires_at is null));

create or replace function public.guard_profile_handle_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_handle_mutation boolean :=
    coalesce(current_setting('cmm.profile_handle_mutation', true), '') = 'change'
    and coalesce(auth.role(), '') = 'service_role';
  v_handle text;
begin
  if tg_op = 'INSERT' then
    new.handle_changed_at := null;
    new.previous_handle := null;
    new.previous_handle_expires_at := null;
    if new.handle is not null then
      if coalesce(auth.role(), '') <> 'service_role' then
        raise exception using errcode = 'PTH01', message = 'HANDLE_INVALID';
      end if;
      if new.handle = any (array[
        'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
      ]::text[]) then
        raise exception using errcode = 'PTH01', message = 'HANDLE_INVALID';
      end if;
      perform pg_advisory_xact_lock(hashtextextended('profile-handle:' || new.handle, 0));
      if exists (
        select 1
        from public.profiles p
        where p.id <> new.id
          and (
            p.handle = new.handle
            or (p.previous_handle = new.handle and p.previous_handle_expires_at > statement_timestamp())
          )
      ) then
        raise exception using errcode = 'PTH02', message = 'HANDLE_UNAVAILABLE';
      end if;
    end if;
  elsif tg_op = 'UPDATE' then
    if new.handle is distinct from old.handle and not v_handle_mutation then
      if old.handle is not null or coalesce(auth.role(), '') <> 'service_role' then
        new.handle := old.handle;
      else
        if new.handle = any (array[
          'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
        ]::text[]) then
          raise exception using errcode = 'PTH01', message = 'HANDLE_INVALID';
        end if;
        perform pg_advisory_xact_lock(hashtextextended('profile-handle:' || new.handle, 0));
        if exists (
          select 1
          from public.profiles p
          where p.id <> old.id
            and (
              p.handle = new.handle
              or (p.previous_handle = new.handle and p.previous_handle_expires_at > statement_timestamp())
            )
        ) then
          raise exception using errcode = 'PTH02', message = 'HANDLE_UNAVAILABLE';
        end if;
        new.handle_changed_at := old.handle_changed_at;
        new.previous_handle := old.previous_handle;
        new.previous_handle_expires_at := old.previous_handle_expires_at;
      end if;
    elsif not v_handle_mutation then
      new.handle_changed_at := old.handle_changed_at;
      new.previous_handle := old.previous_handle;
      new.previous_handle_expires_at := old.previous_handle_expires_at;
    end if;
  end if;

  if coalesce(new.display_name_mode, 'pseudo') = 'pseudo' then
    new.display_name := coalesce(nullif(btrim(new.handle), ''), 'Membre');
  end if;
  return new;
end;
$$;

revoke all on function public.guard_profile_handle_lifecycle()
  from public, anon, authenticated, service_role;

create trigger profiles_handle_lifecycle_guard
before insert or update on public.profiles
for each row execute function public.guard_profile_handle_lifecycle();

-- Profile deletion is reserved for the canonical service-managed erasure
-- finalizer. A direct owner delete would otherwise reset the handle cooldown
-- and release a previous-handle reservation through a later profile insert.
drop policy if exists profiles_delete_owner on public.profiles;
create policy profiles_delete_service
on public.profiles
for delete to service_role
using ((select auth.role()) = 'service_role');
revoke delete on table public.profiles from public, anon, authenticated;
grant delete on table public.profiles to service_role;

create or replace function public.prevent_frozen_profile_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id text := case when tg_op = 'DELETE' then old.id else new.id end;
  v_erasure_state text;
begin
  perform pg_advisory_xact_lock(hashtextextended('account-erasure:' || v_user_id, 0));
  select r.state into v_erasure_state
  from public.account_erasure_requests r
  where r.user_clerk_id = v_user_id
    and r.state not in ('closed', 'cancelled')
  limit 1
  for update;

  if tg_op = 'DELETE' then
    if coalesce(auth.role(), '') = 'service_role' and v_erasure_state = 'verifying' then
      return old;
    end if;
    raise exception 'profile deletion requires the verifying account-erasure state'
      using errcode = '42501';
  end if;

  if v_erasure_state is not null then
    raise exception 'account is frozen for erasure processing'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_frozen_profile_write()
  from public, anon, authenticated, service_role;

-- Keep the prior alias in the existing public identity scope as independent
-- presentation data. Expired values are never projected, including at the
-- exact exclusive expiry boundary.
create or replace function public.public_profile_previous_handle(p_profile_id text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.previous_handle
  from public.profiles p
  where p.id = p_profile_id
    and p.previous_handle is not null
    and p.previous_handle_expires_at > statement_timestamp()
  limit 1
$$;
revoke all on function public.public_profile_previous_handle(text)
  from public, anon, authenticated, service_role;
grant execute on function public.public_profile_previous_handle(text)
  to anon, authenticated, service_role;

create or replace view public.public_profiles
with (security_barrier = true, security_invoker = true)
as
select
  p.id,
  public.public_profile_display_name(p.id) as display_name,
  p.handle,
  p.avatar_url,
  public.public_profile_previous_handle(p.id) as previous_handle
from public.profiles p;
revoke all on table public.public_profiles
  from public, anon, authenticated, service_role;
grant select on table public.public_profiles to anon, authenticated, service_role;

create or replace function public.purge_expired_profile_handles(
  p_as_of timestamptz,
  p_dry_run boolean,
  p_batch_size integer,
  p_expected_user_ids text[]
)
returns table(user_clerk_id text, outcome text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'PROFILE_HANDLE_RETENTION_SERVER_AUTH_REQUIRED';
  end if;
  if p_as_of is null or p_dry_run is null or p_batch_size is null
     or p_batch_size < 1 or p_batch_size > 500
     or (not p_dry_run and coalesce(cardinality(p_expected_user_ids), 0) > p_batch_size) then
    raise exception using errcode = '22023', message = 'PROFILE_HANDLE_RETENTION_INPUT_INVALID';
  end if;

  if p_dry_run then
    return query
    select p.id, 'would_purge'::text
    from public.profiles p
    where p.previous_handle is not null
      and p.previous_handle_expires_at <= p_as_of
    order by p.previous_handle_expires_at, p.id
    limit p_batch_size;
    return;
  end if;

  if p_expected_user_ids is null
     or exists (
       select 1
       from unnest(p_expected_user_ids) as candidate(user_id)
       group by candidate.user_id
       having count(*) > 1
     ) then
    raise exception using errcode = '22023', message = 'PROFILE_HANDLE_RETENTION_CANDIDATES_INVALID';
  end if;
  for v_user_id in
    select p.id
    from public.profiles p
    where p.id = any (p_expected_user_ids)
      and p.previous_handle is not null
      and p.previous_handle_expires_at <= p_as_of
    order by p.id
    for update
  loop
    perform pg_advisory_xact_lock(hashtextextended('account-erasure:' || v_user_id, 0));
    if exists (
      select 1
      from public.account_erasure_requests r
      where r.user_clerk_id = v_user_id
        and r.state not in ('closed', 'cancelled')
    ) then
      continue;
    end if;
    update public.profiles p
    set previous_handle = null,
        previous_handle_expires_at = null
    where p.id = v_user_id
      and p.previous_handle is not null
      and p.previous_handle_expires_at <= p_as_of;
    if found then
      return query select v_user_id, 'purged'::text;
    end if;
  end loop;
end;
$$;
revoke all on function public.purge_expired_profile_handles(timestamptz, boolean, integer, text[])
  from public, anon, authenticated;
grant execute on function public.purge_expired_profile_handles(timestamptz, boolean, integer, text[])
  to service_role;

revoke insert (handle) on table public.profiles from anon, authenticated;
revoke update (handle) on table public.profiles from anon, authenticated;

create or replace function public.profile_handle_transition_expires_at(p_changed_at timestamptz)
returns timestamptz
language sql
immutable
strict
set search_path = pg_catalog
as $$
  select ((p_changed_at at time zone 'UTC') + interval '3 months') at time zone 'UTC'
$$;

revoke all on function public.profile_handle_transition_expires_at(timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.profile_handle_transition_expires_at(timestamptz)
  to service_role;

create or replace function public.change_profile_handle(p_user_id text, p_handle text)
returns table (
  status text,
  current_handle text,
  previous_handle text,
  previous_handle_expires_at timestamptz,
  handle_changed_at timestamptz,
  next_change_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_profile public.profiles%rowtype;
  v_now timestamptz := clock_timestamp();
  v_handle text;
  v_expiry timestamptz;
  v_lock_handle text;
  v_next_change timestamptz;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'HANDLE_SERVER_AUTH_REQUIRED';
  end if;
  if p_user_id is null or length(btrim(p_user_id)) not between 1 and 255
     or p_handle is null
     or char_length(p_handle) not between 3 and 30
     or p_handle collate "C" !~ '^[a-z0-9]+(_[a-z0-9]+)*$'
     or p_handle = any (array[
       'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
     ]::text[]) then
    raise exception using errcode = 'PTH01', message = 'HANDLE_INVALID';
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = p_user_id
  for update;
  if not found then
    raise exception using errcode = 'PTH05', message = 'PROFILE_NOT_FOUND';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account-erasure:' || p_user_id, 0));
  if exists (
    select 1
    from public.account_erasure_requests r
    where r.user_clerk_id = p_user_id
      and r.state not in ('closed', 'cancelled')
  ) then
    raise exception using errcode = 'PTH04', message = 'ACCOUNT_ERASURE_FROZEN';
  end if;

  for v_lock_handle in
    select distinct requested.handle_value
    from unnest(array[p_handle, v_profile.handle, v_profile.previous_handle]) as requested(handle_value)
    where requested.handle_value is not null
    order by requested.handle_value
  loop
    perform pg_advisory_xact_lock(hashtextextended('profile-handle:' || v_lock_handle, 0));
  end loop;

  v_expiry := case
    when v_profile.previous_handle_expires_at > v_now then v_profile.previous_handle_expires_at
    else null
  end;
  v_next_change := case
    when v_profile.handle_changed_at is not null
      then v_profile.handle_changed_at + interval '168 hours'
    else null
  end;

  if v_profile.handle is not distinct from p_handle then
    return query select
      'unchanged'::text,
      v_profile.handle,
      case when v_expiry is not null then v_profile.previous_handle else null end,
      v_expiry,
      v_profile.handle_changed_at,
      v_next_change;
    return;
  end if;

  if exists (
    select 1
    from public.profiles p
    where p.id <> p_user_id
      and (
        p.handle = p_handle
        or (p.previous_handle = p_handle and p.previous_handle_expires_at > v_now)
      )
  ) then
    raise exception using errcode = 'PTH02', message = 'HANDLE_UNAVAILABLE';
  end if;

  if v_profile.handle is not null and v_next_change is not null and v_now < v_next_change then
    raise exception using errcode = 'PTH03', message = 'HANDLE_CHANGE_TOO_SOON';
  end if;

  perform set_config('cmm.profile_handle_mutation', 'change', true);
  if v_profile.handle is null then
    update public.profiles p
    set handle = p_handle,
        display_name = case
          when coalesce(p.display_name_mode, 'pseudo') = 'pseudo' then p_handle
          else p.display_name
        end
    where p.id = p_user_id;

    return query select 'initialized'::text, p_handle, null::text, null::timestamptz,
      null::timestamptz, null::timestamptz;
    return;
  end if;

  update public.profiles p
  set handle = p_handle,
      previous_handle = v_profile.handle,
      previous_handle_expires_at = public.profile_handle_transition_expires_at(v_now),
      handle_changed_at = v_now,
      display_name = case
        when coalesce(p.display_name_mode, 'pseudo') = 'pseudo' then p_handle
        else p.display_name
      end
  where p.id = p_user_id;

  return query select
    'updated'::text,
    p_handle,
    v_profile.handle,
    public.profile_handle_transition_expires_at(v_now),
    v_now,
    v_now + interval '168 hours';
end;
$$;

revoke all on function public.change_profile_handle(text, text)
  from public, anon, authenticated;
grant execute on function public.change_profile_handle(text, text) to service_role;

comment on column public.profiles.handle_changed_at is
  'UTC timestamp of the last effective user-selected handle change; initial handle creation and no-op saves do not set or advance it.';
comment on column public.profiles.previous_handle is
  'The immediately previous public handle, reserved only until previous_handle_expires_at.';
comment on column public.profiles.previous_handle_expires_at is
  'Exclusive UTC expiry for the previous-handle transition; it is not a fixed 90-day duration.';
comment on function public.change_profile_handle(text, text) is
  'Atomic server-only profile handle mutation with account-erasure locking, seven-day cooldown, a single three-calendar-month previous-handle reservation, and pseudo display-name synchronization.';
comment on function public.profile_handle_transition_expires_at(timestamptz) is
  'Adds three calendar months in UTC, including end-of-month adjustment, for a previous profile handle expiry.';

commit;
