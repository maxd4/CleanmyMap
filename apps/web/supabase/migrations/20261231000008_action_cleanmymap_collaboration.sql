-- PURPOSE: separate optional organizer declaration from moderator-confirmed direct collaboration.
-- CALLER: action creation/update service and the existing admin moderation API.
-- AUTHORIZATION_BOUNDARY: clients may declare; confirmation fields are writable only inside the service-only moderation RPC.
-- IDEMPOTENCY: moderation operation_id is retained in the audit row; callers use a fresh id for every transition.
-- ATOMICITY: row transition and immutable audit append execute in one database transaction.
-- FAILURE_BEHAVIOR: invalid, non-public, non-native, unqualified or undeclared confirmations fail closed.
-- SEARCH_PATH: SECURITY DEFINER RPC pins public and pg_catalog.
-- GRANTS: only service_role may execute the RPC or access the private audit table.

alter table public.actions
  add column if not exists cleanmymap_collaboration_declared boolean not null default false,
  add column if not exists cleanmymap_collaboration_confirmed_at timestamptz,
  add column if not exists cleanmymap_collaboration_confirmed_by_clerk_id text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.actions'::regclass and conname='actions_cleanmymap_collaboration_confirmation_pair_check') then
    alter table public.actions add constraint actions_cleanmymap_collaboration_confirmation_pair_check
      check ((cleanmymap_collaboration_confirmed_at is null) = (cleanmymap_collaboration_confirmed_by_clerk_id is null));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.actions'::regclass and conname='actions_cleanmymap_collaboration_declared_check') then
    alter table public.actions add constraint actions_cleanmymap_collaboration_declared_check
      check (cleanmymap_collaboration_declared or cleanmymap_collaboration_confirmed_at is null);
  end if;
end;
$$;

comment on column public.actions.cleanmymap_collaboration_declared is
  'Optional organizer declaration. It does not publish or confirm a direct CleanMyMap relationship.';
comment on column public.actions.cleanmymap_collaboration_confirmed_at is
  'Moderation-only active confirmation timestamp; approval alone never sets this value.';

create table if not exists public.action_cleanmymap_collaboration_audit (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.actions(id) on delete cascade,
  operation_id uuid not null,
  operation text not null check (operation in ('confirmed', 'revoked', 'invalidated')),
  actor_clerk_id text,
  occurred_at timestamptz not null default now(),
  reason text,
  details jsonb not null default '{}'::jsonb
);
create index if not exists action_cleanmymap_collaboration_audit_action_at_idx
  on public.action_cleanmymap_collaboration_audit(action_id, occurred_at desc);
alter table public.action_cleanmymap_collaboration_audit enable row level security;
revoke all on public.action_cleanmymap_collaboration_audit from public, anon, authenticated;
grant select, insert on public.action_cleanmymap_collaboration_audit to service_role;
drop policy if exists action_cleanmymap_collaboration_audit_service_only on public.action_cleanmymap_collaboration_audit;
create policy action_cleanmymap_collaboration_audit_service_only
  on public.action_cleanmymap_collaboration_audit for all to service_role
  using (true) with check (true);

create or replace function public.guard_action_cleanmymap_collaboration()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_actor text;
begin
  if tg_op = 'INSERT' then
    new.cleanmymap_collaboration_declared :=
      coalesce(new.cleanmymap_collaboration_declared, false)
      and new.organizer_type is distinct from 'spontaneous';
    new.cleanmymap_collaboration_confirmed_at := null;
    new.cleanmymap_collaboration_confirmed_by_clerk_id := null;
    return new;
  end if;

  if current_setting('cleanmymap.collaboration_moderation', true) is distinct from '1'
    and (new.cleanmymap_collaboration_confirmed_at is distinct from old.cleanmymap_collaboration_confirmed_at
      or new.cleanmymap_collaboration_confirmed_by_clerk_id is distinct from old.cleanmymap_collaboration_confirmed_by_clerk_id) then
    raise exception 'collaboration confirmation is moderation managed' using errcode = '42501';
  end if;

  if new.organizer_type = 'spontaneous' then
    new.cleanmymap_collaboration_declared := false;
  end if;

  if old.cleanmymap_collaboration_confirmed_at is not null and (
    new.cleanmymap_collaboration_declared is false
    or new.organizer_type is distinct from old.organizer_type
    or new.organizer_id is distinct from old.organizer_id
    or new.organizer_name is distinct from old.organizer_name
    or new.status is distinct from 'approved'
    or new.moderation_visibility is distinct from 'visible'
    or new.access_mode is distinct from 'public'
    or new.cancelled_at is not null
  ) then
    new.cleanmymap_collaboration_confirmed_at := null;
    new.cleanmymap_collaboration_confirmed_by_clerk_id := null;
    v_actor := nullif(current_setting('cleanmymap.collaboration_actor_id', true), '');
    insert into public.action_cleanmymap_collaboration_audit(action_id, operation_id, operation, actor_clerk_id, reason, details)
    values (old.id, gen_random_uuid(), 'invalidated', v_actor, 'Declaration or organizer identity changed',
      jsonb_build_object('reasonCode', case
        when new.organizer_type = 'spontaneous' then 'spontaneous'
        when new.organizer_type is distinct from old.organizer_type or new.organizer_id is distinct from old.organizer_id or new.organizer_name is distinct from old.organizer_name then 'organizer_changed'
        else 'public_eligibility_changed'
      end));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_action_cleanmymap_collaboration on public.actions;
create trigger trg_guard_action_cleanmymap_collaboration
before insert or update of cleanmymap_collaboration_declared, cleanmymap_collaboration_confirmed_at,
  cleanmymap_collaboration_confirmed_by_clerk_id, organizer_type, organizer_id, organizer_name,
  status, moderation_visibility, access_mode, cancelled_at
on public.actions for each row execute function public.guard_action_cleanmymap_collaboration();

create or replace function public.moderate_action_cleanmymap_collaboration(
  p_action_id uuid,
  p_operation_id uuid,
  p_actor_clerk_id text,
  p_operation text,
  p_reason text
)
returns table (confirmed_at timestamptz, confirmed_by_clerk_id text)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_action public.actions%rowtype;
begin
  if p_action_id is null or p_operation_id is null or nullif(btrim(p_actor_clerk_id), '') is null
    or p_operation not in ('confirm', 'revoke') or length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'invalid collaboration moderation request' using errcode = '22023';
  end if;

  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action not found' using errcode = 'P0002'; end if;

  if p_operation = 'confirm' and (
    v_action.creation_origin is distinct from 'native_cleanmymap'
    or v_action.organizer_type is null or v_action.organizer_type = 'spontaneous'
    or nullif(btrim(v_action.organizer_id), '') is null
    or nullif(btrim(v_action.organizer_name), '') is null
    or v_action.cleanmymap_collaboration_declared is not true
    or v_action.status is distinct from 'approved'
    or v_action.moderation_visibility is distinct from 'visible'
    or v_action.access_mode is distinct from 'public'
    or v_action.cancelled_at is not null
    or v_action.published_at is null
  ) then
    raise exception 'action is not eligible for direct collaboration confirmation' using errcode = '42501';
  end if;

  perform set_config('cleanmymap.collaboration_moderation', '1', true);
  perform set_config('cleanmymap.collaboration_actor_id', btrim(p_actor_clerk_id), true);
  if p_operation = 'confirm' then
    update public.actions set cleanmymap_collaboration_confirmed_at = now(),
      cleanmymap_collaboration_confirmed_by_clerk_id = btrim(p_actor_clerk_id)
    where id = p_action_id;
    insert into public.action_cleanmymap_collaboration_audit(action_id, operation_id, operation, actor_clerk_id, reason)
    values (p_action_id, p_operation_id, 'confirmed', btrim(p_actor_clerk_id), btrim(p_reason));
  else
    update public.actions set cleanmymap_collaboration_confirmed_at = null,
      cleanmymap_collaboration_confirmed_by_clerk_id = null
    where id = p_action_id;
    insert into public.action_cleanmymap_collaboration_audit(action_id, operation_id, operation, actor_clerk_id, reason)
    values (p_action_id, p_operation_id, 'revoked', btrim(p_actor_clerk_id), btrim(p_reason));
  end if;
  return query select a.cleanmymap_collaboration_confirmed_at, a.cleanmymap_collaboration_confirmed_by_clerk_id
    from public.actions a where a.id = p_action_id;
end;
$$;
revoke all on function public.moderate_action_cleanmymap_collaboration(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.moderate_action_cleanmymap_collaboration(uuid, uuid, text, text, text) to service_role;
