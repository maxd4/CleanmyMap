-- PURPOSE: revalidate equipment mutation visibility, participation and management rights under transaction locks.
-- CALLER: authenticated equipment-needs API calls these service_role-only RPCs with the verified Clerk actor ID.
-- AUTHORIZATION_BOUNDARY: public future pre-actions, confirmed invite registrations, scoped organization managers, creators, action organizers and active global action admins only.
-- IDEMPOTENCY: commitment replacement and zero-quantity withdrawal keep their stable action/need/volunteer identity.
-- ATOMICITY: action, organization, registration, organizer/profile and need authorization reads are serialized with the mutation.
-- FAILURE_BEHAVIOR: changed visibility, scope, status, ownership or stale revisions raise stable authorization/conflict SQLSTATEs and roll back.
-- SEARCH_PATH: every function pins pg_catalog, public, private, pg_temp.
-- GRANTS: only service_role invokes the public mutation RPCs; the private authorization helper is not executable by application roles.
-- FORWARD_ONLY: 20261202000011 is already applied; this migration replaces its runtime contract without rewriting it.

create or replace function private.can_manage_action_equipment(p_action_id uuid, p_actor_clerk_id text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_creator_id text;
  v_active_role text;
  v_authorized integer;
begin
  if nullif(btrim(p_actor_clerk_id), '') is null then return false; end if;

  select a.created_by_clerk_id into v_creator_id
  from public.actions a where a.id = p_action_id;
  if not found then return false; end if;
  if v_creator_id = p_actor_clerk_id then return true; end if;

  -- The share lock makes organizer revocation serialize with this mutation.
  select 1 into v_authorized
  from public.action_organizers ao
  where ao.action_id = p_action_id and ao.organizer_clerk_id = p_actor_clerk_id
  for share;
  if found then return true; end if;

  -- The profile row is the server projection of Clerk activeRole. Lock it so
  -- a concurrent role change is ordered before or after this mutation.
  select p.active_role_label into v_active_role
  from public.profiles p where p.id = p_actor_clerk_id
  for share;
  return coalesce(v_active_role in ('admin', 'max'), false);
end;
$$;
revoke all on function private.can_manage_action_equipment(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.set_action_equipment_commitment(
  p_action_id uuid, p_need_id uuid, p_volunteer_clerk_id text, p_quantity integer
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_action public.actions%rowtype;
  v_registration_status text;
  v_organization_id uuid;
  v_membership_role text;
  v_member_site uuid;
  v_action_site uuid;
  v_active boolean;
  v_result jsonb;
begin
  if nullif(btrim(p_volunteer_clerk_id), '') is null then
    raise exception 'action_equipment_commitment_access_denied' using errcode = '42501';
  end if;
  if p_quantity not between 0 and 10000 then
    raise exception 'action_equipment_commitment_quantity_invalid' using errcode = '22023';
  end if;

  -- Publication, moderation and action-state changes all update this row.
  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if v_action.cancelled_at is not null
    or coalesce(v_action.review_state, 'not_required') not in ('not_required', 'approved')
    or not public.is_public_future_pre_action_v2(
      v_action.action_phase, v_action.published_at, v_action.moderation_visibility,
      v_action.status, v_action.event_start_at
    ) then
    raise exception 'action_equipment_commitment_access_denied' using errcode = '42501';
  end if;

  if v_action.access_mode = 'invite_link' then
    select r.registration_status into v_registration_status
    from public.action_registrations r
    where r.action_id = p_action_id and r.user_id = btrim(p_volunteer_clerk_id)
    for update;
    if not found or v_registration_status <> 'confirmed' then
      raise exception 'action_equipment_commitment_access_denied' using errcode = '42501';
    end if;
  elsif v_action.access_mode = 'internal' then
    select l.organization_id into v_organization_id
    from public.action_organizations l where l.action_id = p_action_id;
    if not found then raise exception 'action_equipment_commitment_access_denied' using errcode = '42501'; end if;

    -- This is the same organization lock used by membership, site and
    -- organization-evidence revocation. Recheck all scope after acquiring it.
    perform public.organization_lock_enabled(v_organization_id);
    v_membership_role := public.organization_actor_role(v_organization_id, btrim(p_volunteer_clerk_id));
    if v_membership_role not in ('owner', 'manager', 'site_manager') then
      raise exception 'action_equipment_commitment_access_denied' using errcode = '42501';
    end if;
    select m.site_id into v_member_site
    from public.organization_memberships m
    where m.organization_id = v_organization_id
      and m.clerk_user_id = btrim(p_volunteer_clerk_id) and m.state = 'active'
    for share;
    if not found then raise exception 'action_equipment_commitment_access_denied' using errcode = '42501'; end if;

    select l.site_id into v_action_site
    from public.action_organizations l
    join public.organizations o on o.id = l.organization_id
    where l.action_id = p_action_id and l.organization_id = v_organization_id
      and v_action.organizer_type = 'company' and v_action.organizer_id = o.organizer_ref
    for share of l;
    if not found or (v_membership_role = 'site_manager' and v_member_site is distinct from v_action_site) then
      raise exception 'action_equipment_commitment_access_denied' using errcode = '42501';
    end if;
  elsif v_action.access_mode <> 'public' then
    raise exception 'action_equipment_commitment_access_denied' using errcode = '42501';
  end if;

  select n.active into v_active from public.action_equipment_needs n
  where n.action_id = p_action_id and n.id = p_need_id for update;
  if not found then raise exception 'action_equipment_need_not_found' using errcode = 'P0002'; end if;
  if p_quantity > 0 and not v_active then raise exception 'action_equipment_need_inactive' using errcode = 'P0001'; end if;

  insert into public.action_equipment_commitments(action_id, need_id, volunteer_clerk_id, quantity, cancelled_at)
  values(p_action_id, p_need_id, btrim(p_volunteer_clerk_id), p_quantity, case when p_quantity = 0 then now() else null end)
  on conflict(action_id, need_id, volunteer_clerk_id) do update set
    quantity = excluded.quantity,
    cancelled_at = case when excluded.quantity = 0
      then coalesce(action_equipment_commitments.cancelled_at, excluded.cancelled_at) else null end,
    updated_at = case when action_equipment_commitments.quantity is distinct from excluded.quantity
      then now() else action_equipment_commitments.updated_at end
  returning jsonb_build_object('needId', need_id, 'quantity', quantity, 'cancelled', cancelled_at is not null)
  into v_result;
  return v_result;
end;
$$;
revoke all on function public.set_action_equipment_commitment(uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.set_action_equipment_commitment(uuid, uuid, text, integer) to service_role;

-- Retire the actor-less overload. It must not remain a service_role bypass
-- after the authenticated API moves to the identity-bearing signature.
revoke all on function public.set_action_equipment_received(uuid, uuid, integer, integer) from public, anon, authenticated, service_role;

create or replace function public.set_action_equipment_received(
  p_action_id uuid, p_need_id uuid, p_expected_revision integer,
  p_received_quantity integer, p_actor_clerk_id text
) returns public.action_equipment_needs
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_need public.action_equipment_needs;
  v_action public.actions%rowtype;
begin
  if p_received_quantity not between 0 and 10000 then
    raise exception 'action_equipment_received_quantity_invalid' using errcode = '22023';
  end if;
  if nullif(btrim(p_actor_clerk_id), '') is null then
    raise exception 'action_equipment_management_access_denied' using errcode = '42501';
  end if;

  select * into v_action from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  if v_action.status in ('cancelled', 'rejected') or v_action.cancelled_at is not null then
    raise exception 'action_equipment_receipt_closed' using errcode = 'P0001';
  end if;
  if not private.can_manage_action_equipment(p_action_id, btrim(p_actor_clerk_id)) then
    raise exception 'action_equipment_management_access_denied' using errcode = '42501';
  end if;

  select * into v_need from public.action_equipment_needs
  where action_id = p_action_id and id = p_need_id for update;
  if not found or not v_need.active then raise exception 'action_equipment_need_not_found' using errcode = 'P0002'; end if;
  if v_need.revision <> p_expected_revision then
    raise exception 'action_equipment_need_stale' using errcode = '40001';
  end if;
  if v_need.received_quantity is distinct from p_received_quantity then
    update public.action_equipment_needs set received_quantity = p_received_quantity,
      revision = revision + 1, updated_at = now()
    where action_id = p_action_id and id = p_need_id returning * into v_need;
  end if;
  return v_need;
end;
$$;
revoke all on function public.set_action_equipment_received(uuid, uuid, integer, integer, text) from public, anon, authenticated;
grant execute on function public.set_action_equipment_received(uuid, uuid, integer, integer, text) to service_role;
