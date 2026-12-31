-- PURPOSE: persist the server-verified creation channel without reclassifying history.
-- CALLER: the server-only action creation boundary and its import/sync callers.
-- AUTHORIZATION_BOUNDARY: only service_role can pass an explicit creation origin;
--                         INSERT payload values are overwritten by the trigger.
-- IDEMPOTENCY: the existing seven-argument RPC remains the implementation owner;
--              retries return the existing row and its immutable origin.
-- ATOMICITY: origin marker, action insertion and related writes share one transaction.
-- FAILURE_BEHAVIOR: invalid origins and attempts to change an origin fail closed.
-- SEARCH_PATH: SECURITY DEFINER RPC pins public and pg_catalog.
-- GRANTS: browser roles retain prior action columns but cannot select creation_origin.

alter table public.actions
  add column if not exists creation_origin text not null default 'legacy_unknown';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'actions_creation_origin_check'
      and conrelid = 'public.actions'::regclass
  ) then
    alter table public.actions
      add constraint actions_creation_origin_check
      check (creation_origin in ('native_cleanmymap', 'admin_import', 'external_sync', 'legacy_unknown'));
  end if;
end;
$$;

comment on column public.actions.creation_origin is
  'Immutable server-assigned creation channel. Existing and unclassified writes remain legacy_unknown.';

create or replace function public.apply_server_action_creation_origin()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_catalog
as $$
declare
  v_origin text;
begin
  if tg_op = 'UPDATE' then
    if new.creation_origin is distinct from old.creation_origin then
      raise exception 'action creation origin is immutable' using errcode = '42501';
    end if;
    return new;
  end if;

  v_origin := current_setting('cleanmymap.action_creation_origin', true);
  if v_origin in ('native_cleanmymap', 'admin_import', 'external_sync') then
    new.creation_origin := v_origin;
  else
    new.creation_origin := 'legacy_unknown';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_apply_server_action_creation_origin on public.actions;
create trigger trg_apply_server_action_creation_origin
before insert on public.actions
for each row execute function public.apply_server_action_creation_origin();

drop trigger if exists trg_protect_action_creation_origin on public.actions;
create trigger trg_protect_action_creation_origin
before update of creation_origin on public.actions
for each row execute function public.apply_server_action_creation_origin();

-- Explicit channel entry point; the established seven-argument RPC continues
-- to own validation, idempotency, relation writes and existing side effects.
create or replace function public.create_action_with_relations(
  p_action jsonb,
  p_organizers jsonb,
  p_registrations jsonb,
  p_creator_id text,
  p_client_request_id text,
  p_client_request_fingerprint text,
  p_organizer_required boolean,
  p_creation_origin text
)
returns table (action_id uuid, replayed boolean)
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  v_previous_origin text;
begin
  if p_creation_origin is null
    or p_creation_origin not in ('native_cleanmymap', 'admin_import', 'external_sync') then
    raise exception 'invalid action creation origin' using errcode = '22023';
  end if;
  v_previous_origin := current_setting('cleanmymap.action_creation_origin', true);
  perform set_config('cleanmymap.action_creation_origin', p_creation_origin, true);
  return query
  select * from public.create_action_with_relations(
    p_action,
    p_organizers,
    p_registrations,
    p_creator_id,
    p_client_request_id,
    p_client_request_fingerprint,
    p_organizer_required
  );
  perform set_config('cleanmymap.action_creation_origin', coalesce(v_previous_origin, ''), true);
end;
$$;

revoke all on function public.create_action_with_relations(jsonb, jsonb, jsonb, text, text, text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.create_action_with_relations(jsonb, jsonb, jsonb, text, text, text, boolean, text)
  to service_role;

-- PostgREST column privileges are needed because the table is directly
-- readable under existing RLS. Keep every pre-existing column readable while
-- preventing the new internal provenance from becoming a public projection.
revoke select on table public.actions from anon, authenticated;
do $$
declare
  v_columns text;
begin
  select string_agg(format('%I', attname), ', ' order by attnum)
    into v_columns
  from pg_attribute
  where attrelid = 'public.actions'::regclass
    and attnum > 0
    and not attisdropped
    and attname <> 'creation_origin';
  if v_columns is null then
    raise exception 'public.actions has no readable columns';
  end if;
  execute format('grant select (%s) on table public.actions to anon, authenticated', v_columns);
end;
$$;
