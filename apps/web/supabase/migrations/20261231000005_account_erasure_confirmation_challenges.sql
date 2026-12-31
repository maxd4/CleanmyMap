-- PURPOSE: Add short-lived, session-bound, single-use confirmation challenges for account-erasure requests.
-- CALLER: Authenticated Web and Mobile server routes call these RPCs after Clerk authentication.
-- AUTHORIZATION_BOUNDARY: SECURITY DEFINER RPCs require service_role; browser roles receive no table or function privileges.
-- IDEMPOTENCY: Confirmation consumes one challenge atomically and returns its existing request on an exact replay.
-- ATOMICITY: Challenge consumption and durable request creation occur in one database transaction.
-- FAILURE_BEHAVIOR: Invalid scope is denied, expired/reused/cancelled challenges conflict, and no purge handler runs.
-- SEARCH_PATH: Fixed to pg_catalog, public; function execution is revoked from browser roles.
-- GRANTS: Only service_role can execute the three RPCs; no direct table grants are required.

begin;

create table public.account_erasure_confirmation_challenges (
  id uuid primary key default gen_random_uuid(),
  user_clerk_id text not null
    check (length(btrim(user_clerk_id)) between 1 and 255),
  session_id text not null
    check (length(btrim(session_id)) between 1 and 255),
  operation text not null
    check (operation = 'account_erasure_request'),
  token_hash text not null unique
    check (token_hash ~ '^[0-9a-f]{64}$'),
  state text not null default 'prepared'
    check (state in ('prepared', 'consumed', 'cancelled')),
  expires_at timestamptz not null,
  request_id uuid references public.account_erasure_requests(id),
  created_at timestamptz not null default now(),
  consumed_at timestamptz,
  cancelled_at timestamptz,
  constraint account_erasure_confirmation_challenge_lifecycle check (
    (state = 'prepared' and consumed_at is null and cancelled_at is null and request_id is null)
    or (state = 'consumed' and consumed_at is not null and cancelled_at is null and request_id is not null)
    or (state = 'cancelled' and cancelled_at is not null)
  )
);

create index account_erasure_confirmation_challenges_scope_idx
  on public.account_erasure_confirmation_challenges (user_clerk_id, session_id, expires_at desc);

alter table public.account_erasure_confirmation_challenges enable row level security;
revoke all privileges on table public.account_erasure_confirmation_challenges
  from public, anon, authenticated, service_role;

create or replace function public.prepare_account_erasure_confirmation(
  p_user_clerk_id text,
  p_session_id text,
  p_operation text,
  p_token_hash text
)
returns table (expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id text := btrim(coalesce(p_user_clerk_id, ''));
  v_session_id text := btrim(coalesce(p_session_id, ''));
  v_expires_at timestamptz := now() + interval '10 minutes';
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'account erasure confirmation requires server authorization'
      using errcode = '42501';
  end if;
  if length(v_user_id) not between 1 and 255
     or length(v_session_id) not between 1 and 255
     or p_operation is distinct from 'account_erasure_request'
     or p_token_hash is null
     or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid account erasure confirmation'
      using errcode = '22023';
  end if;

  delete from public.account_erasure_confirmation_challenges c
  where c.user_clerk_id = v_user_id
    and c.expires_at < now() - interval '24 hours';

  insert into public.account_erasure_confirmation_challenges
    (user_clerk_id, session_id, operation, token_hash, expires_at)
  values (v_user_id, v_session_id, p_operation, p_token_hash, v_expires_at);

  return query select v_expires_at;
end;
$$;

create or replace function public.confirm_account_erasure_confirmation(
  p_user_clerk_id text,
  p_session_id text,
  p_operation text,
  p_token_hash text,
  p_request_source text
)
returns table (request_id uuid, state text, created boolean)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_challenge public.account_erasure_confirmation_challenges%rowtype;
  v_user_id text := btrim(coalesce(p_user_clerk_id, ''));
  v_session_id text := btrim(coalesce(p_session_id, ''));
  v_request_id uuid;
  v_state text;
  v_created boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'account erasure confirmation requires server authorization'
      using errcode = '42501';
  end if;

  select c.* into v_challenge
  from public.account_erasure_confirmation_challenges c
  where c.token_hash = p_token_hash
  for update;
  if not found then
    raise exception 'account erasure confirmation is invalid'
      using errcode = 'PT409';
  end if;
  if v_challenge.user_clerk_id <> v_user_id
     or v_challenge.session_id <> v_session_id
     or v_challenge.operation is distinct from p_operation
     or p_operation is distinct from 'account_erasure_request' then
    raise exception 'account erasure confirmation scope mismatch'
      using errcode = '42501';
  end if;

  if v_challenge.state = 'consumed' then
    select r.id, r.state into v_request_id, v_state
    from public.account_erasure_requests r
    where r.id = v_challenge.request_id;
    if not found then
      raise exception 'account erasure request is unavailable'
        using errcode = 'PT409';
    end if;
    return query select v_request_id, v_state, false;
    return;
  end if;
  if v_challenge.state <> 'prepared' or v_challenge.expires_at <= now() then
    raise exception 'account erasure confirmation is expired or cancelled'
      using errcode = 'PT409';
  end if;

  select r.request_id, r.state, r.created
    into v_request_id, v_state, v_created
  from public.request_account_erasure(v_user_id, p_request_source) r;

  update public.account_erasure_confirmation_challenges c
  set state = 'consumed', consumed_at = now(), request_id = v_request_id
  where c.id = v_challenge.id;

  return query select v_request_id, v_state, v_created;
end;
$$;

create or replace function public.cancel_account_erasure_confirmation(
  p_user_clerk_id text,
  p_session_id text,
  p_operation text,
  p_token_hash text
)
returns table (cancelled boolean, request_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_challenge public.account_erasure_confirmation_challenges%rowtype;
  v_user_id text := btrim(coalesce(p_user_clerk_id, ''));
  v_session_id text := btrim(coalesce(p_session_id, ''));
  v_updated_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'account erasure confirmation requires server authorization'
      using errcode = '42501';
  end if;

  select c.* into v_challenge
  from public.account_erasure_confirmation_challenges c
  where c.token_hash = p_token_hash
  for update;
  if not found then
    raise exception 'account erasure confirmation is invalid'
      using errcode = 'PT409';
  end if;
  if v_challenge.user_clerk_id <> v_user_id
     or v_challenge.session_id <> v_session_id
     or v_challenge.operation is distinct from p_operation
     or p_operation is distinct from 'account_erasure_request' then
    raise exception 'account erasure confirmation scope mismatch'
      using errcode = '42501';
  end if;

  if v_challenge.state = 'cancelled' then
    return query select true, v_challenge.request_id;
    return;
  end if;
  if v_challenge.state = 'prepared' then
    if v_challenge.expires_at <= now() then
      raise exception 'account erasure confirmation is expired'
        using errcode = 'PT409';
    end if;
    update public.account_erasure_confirmation_challenges c
    set state = 'cancelled', cancelled_at = now()
    where c.id = v_challenge.id;
    return query select true, null::uuid;
    return;
  end if;

  update public.account_erasure_requests r
  set state = 'cancelled'
  where r.id = v_challenge.request_id
    and r.user_clerk_id = v_user_id
    and r.state = 'requested'
  returning r.id into v_updated_id;
  if v_updated_id is null then
    raise exception 'account erasure request can no longer be cancelled'
      using errcode = 'PT409';
  end if;
  update public.account_erasure_confirmation_challenges c
  set state = 'cancelled', cancelled_at = now()
  where c.id = v_challenge.id;
  return query select true, v_updated_id;
end;
$$;

revoke all on function public.prepare_account_erasure_confirmation(text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.confirm_account_erasure_confirmation(text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.cancel_account_erasure_confirmation(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.prepare_account_erasure_confirmation(text, text, text, text)
  to service_role;
grant execute on function public.confirm_account_erasure_confirmation(text, text, text, text, text)
  to service_role;
grant execute on function public.cancel_account_erasure_confirmation(text, text, text, text)
  to service_role;

comment on table public.account_erasure_confirmation_challenges is
  'Short-lived, session-bound confirmation challenges; tokens are stored only as SHA-256 digests and expire after ten minutes.';

commit;
