-- PURPOSE: persist requested equipment, private volunteer promises and organizer-confirmed receipts separately.
-- CALLER: authenticated API routes use the service role after per-action authorization.
-- AUTHORIZATION_BOUNDARY: private tables and RPCs are not callable by anon/authenticated roles.
-- IDEMPOTENCY: stable need/volunteer unique keys make repeated replacements and promise updates converge.
-- ATOMICITY: a preparation JSON update and its need projection share one transaction via trigger; each promise/receipt mutation is one RPC transaction.
-- FAILURE_BEHAVIOR: invalid quantities, stale need snapshots and unknown active needs raise stable SQLSTATEs.
-- SEARCH_PATH: every function pins pg_catalog, public, pg_temp.
-- GRANTS: service_role only; no public row-level access.

create table public.action_equipment_needs (
  id uuid primary key,
  action_id uuid not null references public.actions(id) on delete cascade,
  catalog_key text,
  custom_label text,
  display_label text not null,
  requested_quantity integer not null check (requested_quantity between 1 and 10000),
  received_quantity integer not null default 0 check (received_quantity between 0 and 10000),
  active boolean not null default true,
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint action_equipment_needs_action_id_id_unique unique (action_id, id),
  constraint action_equipment_needs_catalog_check check (
    catalog_key is null or catalog_key in ('glovesPairs','garbageBags','cigaretteButtBags','grabbers','highVisibilityVests')
  ),
  constraint action_equipment_needs_label_check check (
    (catalog_key is not null and custom_label is null)
    or (catalog_key is null and custom_label is not null and length(btrim(custom_label)) between 1 and 120)
  ),
  constraint action_equipment_needs_display_label_check check (length(btrim(display_label)) between 1 and 120)
);
create unique index action_equipment_needs_active_catalog_unique
  on public.action_equipment_needs(action_id, catalog_key)
  where active and catalog_key is not null;
create unique index action_equipment_needs_active_custom_label_unique
  on public.action_equipment_needs(action_id, lower(btrim(custom_label)))
  where active and catalog_key is null;
create index action_equipment_needs_active_action_idx
  on public.action_equipment_needs(action_id, display_label) where active;

create table public.action_equipment_commitments (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.actions(id) on delete cascade,
  need_id uuid not null references public.action_equipment_needs(id) on delete cascade,
  volunteer_clerk_id text not null,
  quantity integer not null default 0 check (quantity between 0 and 10000),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint action_equipment_commitments_cancel_state_check check (
    (quantity = 0 and cancelled_at is not null) or (quantity > 0 and cancelled_at is null)
  ),
  constraint action_equipment_commitments_need_action_fk foreign key (action_id, need_id)
    references public.action_equipment_needs(action_id, id) deferrable initially deferred
);
create unique index action_equipment_commitments_volunteer_need_unique
  on public.action_equipment_commitments(action_id, need_id, volunteer_clerk_id);
create index action_equipment_commitments_active_need_idx
  on public.action_equipment_commitments(action_id, need_id) where cancelled_at is null;

create or replace function public.cancel_action_equipment_commitments_on_action_cancel()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.status = 'cancelled' and old.status is distinct from new.status then
    update public.action_equipment_commitments
      set quantity = 0, cancelled_at = coalesce(cancelled_at, now()), updated_at = now()
      where action_id = new.id and cancelled_at is null;
  end if;
  return new;
end;
$$;
revoke all on function public.cancel_action_equipment_commitments_on_action_cancel() from public, anon, authenticated;
grant execute on function public.cancel_action_equipment_commitments_on_action_cancel() to service_role;
drop trigger if exists actions_cancel_equipment_commitments on public.actions;
create trigger actions_cancel_equipment_commitments
after update of status on public.actions
for each row execute function public.cancel_action_equipment_commitments_on_action_cancel();

create or replace function public.cancel_action_equipment_commitment_on_registration_cancel()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.registration_status = 'cancelled' and old.registration_status is distinct from new.registration_status then
    update public.action_equipment_commitments
      set quantity = 0, cancelled_at = coalesce(cancelled_at, now()), updated_at = now()
      where action_id = new.action_id and volunteer_clerk_id = new.user_id and cancelled_at is null;
  end if;
  return new;
end;
$$;
revoke all on function public.cancel_action_equipment_commitment_on_registration_cancel() from public, anon, authenticated;
grant execute on function public.cancel_action_equipment_commitment_on_registration_cancel() to service_role;
drop trigger if exists action_registrations_cancel_equipment_commitments on public.action_registrations;
create trigger action_registrations_cancel_equipment_commitments
after update of registration_status on public.action_registrations
for each row execute function public.cancel_action_equipment_commitment_on_registration_cancel();

alter table public.action_equipment_needs enable row level security;
alter table public.action_equipment_commitments enable row level security;
revoke all on public.action_equipment_needs, public.action_equipment_commitments from public, anon, authenticated;
grant select, insert, update, delete on public.action_equipment_needs, public.action_equipment_commitments to service_role;

create or replace function public.sync_action_equipment_needs_from_preparation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_item jsonb;
  v_id uuid;
  v_key text;
  v_label text;
  v_custom text;
  v_quantity integer;
  v_seen uuid[] := '{}';
  v_keys text[] := '{}';
  v_count integer := 0;
begin
  if jsonb_typeof(new.preparation_data -> 'equipmentNeeds') is distinct from 'array' then
    return new;
  end if;
  if jsonb_array_length(new.preparation_data -> 'equipmentNeeds') > 30 then
    raise exception 'action_equipment_needs_limit' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(new.preparation_data -> 'equipmentNeeds') loop
    v_count := v_count + 1;
    begin v_id := (v_item ->> 'id')::uuid;
    exception when others then raise exception 'action_equipment_need_id_invalid' using errcode = '22023'; end;
    if v_id = any(v_seen) then raise exception 'action_equipment_need_id_duplicate' using errcode = '22023'; end if;
    v_seen := array_append(v_seen, v_id);
    v_key := nullif(v_item ->> 'catalogKey', '');
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity not between 1 and 10000 then raise exception 'action_equipment_need_quantity_invalid' using errcode = '22023'; end if;
    if v_key is not null then
      if v_key = any(v_keys) or v_key not in ('glovesPairs','garbageBags','cigaretteButtBags','grabbers','highVisibilityVests') then
        raise exception 'action_equipment_need_catalog_invalid' using errcode = '22023';
      end if;
      v_keys := array_append(v_keys, v_key);
      v_custom := null;
      v_label := case v_key
        when 'glovesPairs' then 'Paires de gants'
        when 'garbageBags' then 'Sacs poubelles'
        when 'cigaretteButtBags' then 'Sachets à mégots'
        when 'grabbers' then 'Pinces de ramassage'
        when 'highVisibilityVests' then 'Gilets haute visibilité'
      end;
    else
      v_custom := left(btrim(coalesce(v_item ->> 'label', '')), 120);
      if v_custom = '' then raise exception 'action_equipment_need_label_invalid' using errcode = '22023'; end if;
      v_label := v_custom;
    end if;
    insert into public.action_equipment_needs(id, action_id, catalog_key, custom_label, display_label,
      requested_quantity, active, revision)
    values (v_id, new.id, v_key, v_custom, v_label, v_quantity, true, 1)
    on conflict (id) do update set
      catalog_key=excluded.catalog_key, custom_label=excluded.custom_label, display_label=excluded.display_label,
      requested_quantity=excluded.requested_quantity, active=true,
      revision=case when (action_equipment_needs.catalog_key, action_equipment_needs.custom_label, action_equipment_needs.display_label, action_equipment_needs.requested_quantity, action_equipment_needs.active)
        is distinct from (excluded.catalog_key, excluded.custom_label, excluded.display_label, excluded.requested_quantity, true)
        then action_equipment_needs.revision+1 else action_equipment_needs.revision end,
      updated_at=case when (action_equipment_needs.catalog_key, action_equipment_needs.custom_label, action_equipment_needs.display_label, action_equipment_needs.requested_quantity, action_equipment_needs.active)
        is distinct from (excluded.catalog_key, excluded.custom_label, excluded.display_label, excluded.requested_quantity, true)
        then now() else action_equipment_needs.updated_at end
    where action_equipment_needs.action_id=excluded.action_id;
    if not found then raise exception 'action_equipment_need_id_conflict' using errcode = '23505'; end if;
  end loop;
  update public.action_equipment_needs n set active=false, revision=revision+1, updated_at=now()
  where n.action_id=new.id and n.active and not (n.id=any(v_seen));
  return new;
end;
$$;
revoke all on function public.sync_action_equipment_needs_from_preparation() from public, anon, authenticated, service_role;
grant execute on function public.sync_action_equipment_needs_from_preparation() to service_role;
drop trigger if exists actions_sync_equipment_needs on public.actions;
create trigger actions_sync_equipment_needs
after insert or update of preparation_data on public.actions
for each row execute function public.sync_action_equipment_needs_from_preparation();

create or replace function public.set_action_equipment_commitment(
  p_action_id uuid, p_need_id uuid, p_volunteer_clerk_id text, p_quantity integer
) returns jsonb
language plpgsql security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare v_active boolean; v_result jsonb; v_status public.actions.status%type; v_phase public.actions.action_phase%type; v_access_mode text; v_registration_status text;
begin
  if p_quantity not between 0 and 10000 then raise exception 'action_equipment_commitment_quantity_invalid' using errcode='22023'; end if;
  select status, action_phase, access_mode into v_status, v_phase, v_access_mode from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  if v_status in ('cancelled','rejected') or v_phase<>'pre_action' then raise exception 'action_equipment_commitment_closed' using errcode='P0001'; end if;
  if v_access_mode='invite_link' then
    select registration_status into v_registration_status from public.action_registrations
      where action_id=p_action_id and user_id=p_volunteer_clerk_id for update;
    if not found or v_registration_status<>'confirmed' then raise exception 'action_equipment_commitment_access_denied' using errcode='42501'; end if;
  end if;
  select active into v_active from public.action_equipment_needs where action_id=p_action_id and id=p_need_id for update;
  if not found then raise exception 'action_equipment_need_not_found' using errcode='P0002'; end if;
  if p_quantity>0 and not v_active then raise exception 'action_equipment_need_inactive' using errcode='P0001'; end if;
  insert into public.action_equipment_commitments(action_id,need_id,volunteer_clerk_id,quantity,cancelled_at)
  values(p_action_id,p_need_id,p_volunteer_clerk_id,p_quantity,case when p_quantity=0 then now() else null end)
  on conflict(action_id,need_id,volunteer_clerk_id) do update set
    quantity=excluded.quantity,
    cancelled_at=case when excluded.quantity=0 then coalesce(action_equipment_commitments.cancelled_at, excluded.cancelled_at) else null end,
    updated_at=case when action_equipment_commitments.quantity is distinct from excluded.quantity then now() else action_equipment_commitments.updated_at end
  returning jsonb_build_object('needId',need_id,'quantity',quantity,'cancelled',cancelled_at is not null) into v_result;
  return v_result;
end;
$$;
revoke all on function public.set_action_equipment_commitment(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.set_action_equipment_commitment(uuid,uuid,text,integer) to service_role;

create or replace function public.set_action_equipment_received(
  p_action_id uuid, p_need_id uuid, p_expected_revision integer, p_received_quantity integer
) returns public.action_equipment_needs
language plpgsql security invoker
set search_path = pg_catalog, public, pg_temp
as $$
declare v_need public.action_equipment_needs; v_status public.actions.status%type;
begin
  if p_received_quantity not between 0 and 10000 then raise exception 'action_equipment_received_quantity_invalid' using errcode='22023'; end if;
  select status into v_status from public.actions where id=p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode='P0002'; end if;
  if v_status in ('cancelled','rejected') then raise exception 'action_equipment_receipt_closed' using errcode='P0001'; end if;
  select * into v_need from public.action_equipment_needs where action_id=p_action_id and id=p_need_id for update;
  if not found or not v_need.active then raise exception 'action_equipment_need_not_found' using errcode='P0002'; end if;
  if v_need.revision<>p_expected_revision then raise exception 'action_equipment_need_stale' using errcode='40001'; end if;
  if v_need.received_quantity is distinct from p_received_quantity then
    update public.action_equipment_needs set received_quantity=p_received_quantity, revision=revision+1,
      updated_at=now() where action_id=p_action_id and id=p_need_id returning * into v_need;
  end if;
  return v_need;
end;
$$;
revoke all on function public.set_action_equipment_received(uuid,uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.set_action_equipment_received(uuid,uuid,integer,integer) to service_role;

create or replace function public.get_action_equipment_needs(
  p_action_id uuid, p_volunteer_clerk_id text, p_include_aggregates boolean
) returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',n.id,'catalogKey',n.catalog_key,'label',n.display_label,'quantity',n.requested_quantity,
    'revision',n.revision,
    'ownQuantity',coalesce(own.quantity,0),
    'pledgedQuantity',case when p_include_aggregates then coalesce(total.pledged,0) else null end,
    'receivedQuantity',case when p_include_aggregates then n.received_quantity else null end,
    'active',n.active
  ) order by n.created_at,n.id),'[]'::jsonb)
  from public.action_equipment_needs n
  left join public.action_equipment_commitments own on own.action_id=n.action_id and own.need_id=n.id
    and own.volunteer_clerk_id=p_volunteer_clerk_id and own.cancelled_at is null and own.quantity>0
  left join lateral (
    select sum(c.quantity)::integer as pledged from public.action_equipment_commitments c
    where c.action_id=n.action_id and c.need_id=n.id and c.cancelled_at is null and c.quantity>0
  ) total on true
  where n.action_id=p_action_id and (n.active or (own.id is not null));
$$;
revoke all on function public.get_action_equipment_needs(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.get_action_equipment_needs(uuid,text,boolean) to service_role;
