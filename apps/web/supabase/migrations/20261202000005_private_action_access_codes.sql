-- PURPOSE: add a separate, revocable short code to existing private invitation records.
-- SECURITY: HMAC only is persisted; bearer URLs and their lifecycle remain independent.
-- CALLER: authenticated manager API and bounded public code-resolution API.
-- SEARCH_PATH: fixed; functions are service_role only.

alter table public.action_invitation_links
  add column if not exists access_code_hash text,
  add column if not exists access_code_expires_at timestamptz,
  add column if not exists access_code_revoked_at timestamptz;

create unique index if not exists action_invitation_links_access_code_hash_idx
  on public.action_invitation_links (access_code_hash)
  where access_code_hash is not null;

create or replace function public.set_action_private_access_code(
  p_action_id uuid,
  p_code_hash text,
  p_actor_id text
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_expires timestamptz := v_now + interval '3 months';
begin
  if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'private_action_code_hash_invalid' using errcode = '22023';
  end if;
  if nullif(trim(p_actor_id), '') is null then
    raise exception 'private_action_code_actor_required' using errcode = '22023';
  end if;
  if nullif(trim(p_actor_id), '') is null then
    raise exception 'private_action_code_actor_required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.actions a where a.id = p_action_id and a.access_mode = 'invite_link'
      and a.action_phase = 'pre_action' and a.status in ('pending', 'approved')
  ) then
    raise exception 'private_action_code_lifecycle_closed' using errcode = 'P0001';
  end if;
  update public.action_invitation_links
     set access_code_hash = p_code_hash,
         access_code_expires_at = v_expires,
         access_code_revoked_at = null
   where action_id = p_action_id;
  if not found then
    insert into public.action_invitation_links (
      action_id, token_hash, created_at, rotated_at, expires_at, revoked_at, created_by_clerk_id,
      access_code_hash, access_code_expires_at, access_code_revoked_at
    ) values (
      p_action_id, p_code_hash, v_now, v_now, v_now, v_now, p_actor_id,
      p_code_hash, v_expires, null
    );
  end if;
  return v_expires;
end;
$$;

create or replace function public.revoke_action_private_access_code(
  p_action_id uuid,
  p_actor_id text
)
returns void
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if nullif(trim(p_actor_id), '') is null then
    raise exception 'private_action_code_actor_required' using errcode = '22023';
  end if;
  update public.action_invitation_links
     set access_code_revoked_at = coalesce(access_code_revoked_at, timezone('utc', now()))
   where action_id = p_action_id and access_code_hash is not null;
end;
$$;

create or replace function public.request_private_action_registration(
  p_action_id uuid,
  p_user_id text,
  p_token_hash text
)
returns table (registration_id uuid, registration_status text)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_registration public.action_registrations;
  v_invitation public.action_invitation_links;
  v_action public.actions;
  v_now timestamptz := timezone('utc', now());
  v_local_now timestamp := timezone('Europe/Paris', v_now);
  v_code_match boolean;
begin
  if nullif(trim(p_user_id), '') is null then
    raise exception 'private_registration_user_required' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'private_registration_invitation_invalid' using errcode = 'P0001';
  end if;
  select * into v_invitation from public.action_invitation_links
   where action_id = p_action_id
     and (token_hash = p_token_hash or access_code_hash = p_token_hash)
   for update;
  v_code_match := v_invitation.access_code_hash = p_token_hash;
  if not found
     or (v_code_match and (v_invitation.access_code_revoked_at is not null or v_invitation.access_code_expires_at <= v_now))
     or (not v_code_match and (v_invitation.revoked_at is not null or v_invitation.expires_at <= v_now)) then
    raise exception 'private_registration_invitation_invalid' using errcode = 'P0001';
  end if;
  select * into v_action from public.actions where id = p_action_id for update;
  if not found or v_action.access_mode <> 'invite_link'
     or v_action.status not in ('pending', 'approved') or v_action.action_phase <> 'pre_action' then
    raise exception 'private_registration_action_unavailable' using errcode = 'P0001';
  end if;
  if v_action.action_date < v_local_now::date or (v_action.action_date = v_local_now::date
     and coalesce(v_action.event_start_time, '00:00:00'::time) <= v_local_now::time) then
    raise exception 'private_registration_action_awaiting_finalization' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_action_id::text || ':' || p_user_id, 0));
  select * into v_registration from public.action_registrations
   where action_id = p_action_id and user_id = p_user_id for update;
  if v_registration.id is null then
    insert into public.action_registrations (action_id,user_id,registered_at,registration_status,registration_source,registration_cancellation_reason)
    values (p_action_id,p_user_id,v_now,'confirmed','invite_link',null) returning * into v_registration;
  elsif v_registration.registration_status = 'cancelled' then
    raise exception 'private_registration_already_decided' using errcode = 'P0001';
  elsif v_registration.registration_status = 'pending' then
    update public.action_registrations set registered_at = coalesce(v_registration.registered_at,v_now),
      registration_status = 'confirmed', registration_source = 'invite_link', registration_cancellation_reason = null
    where id = v_registration.id returning * into v_registration;
  end if;
  return query select v_registration.id, v_registration.registration_status;
end;
$$;

revoke all on function public.set_action_private_access_code(uuid, text, text) from public, anon, authenticated;
revoke all on function public.revoke_action_private_access_code(uuid, text) from public, anon, authenticated;
revoke all on function public.request_private_action_registration(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_action_private_access_code(uuid, text, text) to service_role;
grant execute on function public.revoke_action_private_access_code(uuid, text) to service_role;
grant execute on function public.request_private_action_registration(uuid, text, text) to service_role;
