-- PURPOSE: Persist one fail-closed account-erasure request and freeze profile writes.
-- CALLER: Authenticated server routes use the service-role-only request RPC.
-- AUTHORIZATION_BOUNDARY: RLS is enabled without browser policies; service_role is explicit.
-- IDEMPOTENCY: A per-account advisory transaction lock and partial unique index serialize requests.
-- ATOMICITY: Request creation and profile writes share the same per-account transaction lock.
-- FAILURE_BEHAVIOR: Profile writes fail closed while any non-terminal request exists.
-- SEARCH_PATH: SECURITY DEFINER functions use a fixed pg_catalog, public search path.
-- DESTRUCTIVE_EFFECTS: No profile, Clerk identity, report, or storage data is deleted.

begin;

create table public.account_erasure_requests (
  id uuid primary key default gen_random_uuid(),
  user_clerk_id text not null
    check (length(btrim(user_clerk_id)) between 1 and 255),
  state text not null default 'requested'
    check (state in (
      'requested', 'frozen', 'inventoried', 'processing',
      'awaiting_exception', 'retrying', 'verifying', 'closed', 'cancelled'
    )),
  request_source text not null
    check (request_source in ('mobile', 'web', 'contact')),
  reason_code text not null default 'account_owner_request'
    check (reason_code = 'account_owner_request'),
  frozen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  cancelled_at timestamptz,
  constraint account_erasure_requests_terminal_timestamp check (
    (state = 'closed') = (closed_at is not null)
    and (state = 'cancelled') = (cancelled_at is not null)
  )
);

create unique index account_erasure_requests_one_active_per_account
  on public.account_erasure_requests (user_clerk_id)
  where state not in ('closed', 'cancelled');

create index account_erasure_requests_state_created_idx
  on public.account_erasure_requests (state, created_at);

alter table public.account_erasure_requests enable row level security;
revoke all privileges on table public.account_erasure_requests
  from public, anon, authenticated;
grant select on table public.account_erasure_requests to service_role;
grant update (state, closed_at, cancelled_at)
  on table public.account_erasure_requests to service_role;

create or replace function public.request_account_erasure(p_user_clerk_id text, p_request_source text)
returns table (request_id uuid, state text, created boolean)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing public.account_erasure_requests%rowtype;
  v_created public.account_erasure_requests%rowtype;
  v_user_id text := btrim(coalesce(p_user_clerk_id, ''));
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'account erasure request requires server authorization'
      using errcode = '42501';
  end if;
  if length(v_user_id) not between 1 and 255
     or p_request_source is null
     or p_request_source not in ('mobile', 'web', 'contact') then
    raise exception 'invalid account erasure request'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('account-erasure:' || v_user_id, 0));

  select * into v_existing
  from public.account_erasure_requests r
  where r.user_clerk_id = v_user_id
    and r.state not in ('closed', 'cancelled')
  for update;

  if found then
    return query select v_existing.id, v_existing.state, false;
    return;
  end if;

  insert into public.account_erasure_requests (user_clerk_id, request_source)
  values (v_user_id, p_request_source)
  returning * into v_created;

  return query select v_created.id, v_created.state, true;
end;
$$;

revoke all on function public.request_account_erasure(text, text)
  from public, anon, authenticated;
grant execute on function public.request_account_erasure(text, text)
  to service_role;

create or replace function public.enforce_account_erasure_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.user_clerk_id is distinct from old.user_clerk_id
     or new.request_source is distinct from old.request_source
     or new.reason_code is distinct from old.reason_code
     or new.frozen_at is distinct from old.frozen_at
     or new.created_at is distinct from old.created_at then
    raise exception 'account erasure request identity is immutable'
      using errcode = '23514';
  end if;

  if new.state = old.state then
    raise exception 'account erasure state transition required'
      using errcode = 'PT409';
  end if;

  if not (
    (old.state = 'requested' and new.state in ('frozen', 'cancelled')) or
    (old.state = 'frozen' and new.state in ('inventoried', 'cancelled')) or
    (old.state = 'inventoried' and new.state in ('processing', 'awaiting_exception', 'cancelled')) or
    (old.state = 'processing' and new.state in ('awaiting_exception', 'retrying', 'verifying')) or
    (old.state = 'awaiting_exception' and new.state in ('retrying', 'cancelled')) or
    (old.state = 'retrying' and new.state in ('processing', 'awaiting_exception')) or
    (old.state = 'verifying' and new.state in ('closed', 'retrying', 'awaiting_exception'))
  ) then
    raise exception 'invalid account erasure state transition'
      using errcode = 'PT409';
  end if;

  new.updated_at := now();
  new.closed_at := case when new.state = 'closed' then now() else null end;
  new.cancelled_at := case when new.state = 'cancelled' then now() else null end;
  return new;
end;
$$;

create trigger account_erasure_requests_transition_guard
before update on public.account_erasure_requests
for each row execute function public.enforce_account_erasure_transition();

revoke all on function public.enforce_account_erasure_transition()
  from public, anon, authenticated, service_role;

create or replace function public.prevent_frozen_profile_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id text := case when tg_op = 'DELETE' then old.id else new.id end;
begin
  perform pg_advisory_xact_lock(hashtextextended('account-erasure:' || v_user_id, 0));
  if exists (
    select 1 from public.account_erasure_requests r
    where r.user_clerk_id = v_user_id
      and r.state not in ('closed', 'cancelled')
  ) then
    raise exception 'account is frozen for erasure processing'
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger profiles_account_erasure_freeze_guard
before insert or update or delete on public.profiles
for each row execute function public.prevent_frozen_profile_write();

revoke all on function public.prevent_frozen_profile_write()
  from public, anon, authenticated, service_role;

comment on table public.account_erasure_requests is
  'Durable account-erasure workflow state. A non-terminal request freezes profile writes; destructive domain handlers are not enabled by this table.';

commit;
