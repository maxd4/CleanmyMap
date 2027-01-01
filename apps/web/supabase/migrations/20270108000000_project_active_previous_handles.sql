-- PURPOSE: expose active previous handles only on already public or authorized identity read models.
-- CALLER: service_role invokes the public action projection; organization service invokes the scoped team projection.
-- AUTHORIZATION_BOUNDARY: action profiles require existing per-action public visibility consent; organization roster requires an active authorized organization role.
-- IDEMPOTENCY: definitions can be replayed; no data is mutated.
-- ATOMICITY: function and privilege changes are transactional with the migration.
-- FAILURE_BEHAVIOR: invalid or unavailable scope keeps existing fail-closed behavior; expired handles project as null.
-- SEARCH_PATH: fixed for both SECURITY DEFINER functions.
-- GRANTS: service_role only for both RPCs; no direct browser invocation.

create or replace function public.load_public_action_participant_visibility(p_action_id uuid)
returns table (registered_count integer, profiles jsonb)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_action public.actions%rowtype;
  v_now timestamptz := statement_timestamp();
begin
  select * into v_action from public.actions where id = p_action_id;
  if not found or v_action.status <> 'approved'
     or coalesce(v_action.access_mode, 'public') <> 'public'
     or coalesce(v_action.moderation_visibility, 'visible') = 'hidden'
     or v_action.published_at is null
     or (v_action.action_phase = 'pre_action' and v_action.event_start_at <= v_now)
     or v_action.action_phase not in ('pre_action', 'post_action_complete') then
    return query select 0, '[]'::jsonb;
    return;
  end if;

  if v_action.action_phase = 'pre_action' then
    return query
    select (select count(*)::integer from public.action_registrations ar
      where ar.action_id = p_action_id and ar.registration_status = 'confirmed'),
      coalesce((select jsonb_agg(jsonb_build_object(
        'displayName', coalesce(nullif(btrim(profiles.display_name), ''), nullif(btrim(profiles.handle), '')),
        'handle', nullif(btrim(profiles.handle), ''),
        'previousHandle', case when profiles.previous_handle_expires_at > v_now then profiles.previous_handle end,
        'previousHandleExpiresAt', case when profiles.previous_handle_expires_at > v_now then profiles.previous_handle_expires_at end,
        'avatarUrl', profiles.avatar_url
      ) order by profiles.display_name, profiles.handle)
      from (
        select pp.display_name, pp.handle, pp.avatar_url, p.previous_handle, p.previous_handle_expires_at
        from public.action_registrations ar
        join public.action_participant_visibility_consents c
          on c.action_id = ar.action_id and c.user_id = ar.user_id
         and c.revoked_at is null and c.age_eligible
        join public.public_profiles pp on pp.id = ar.user_id
        join public.profiles p on p.id = pp.id
        where ar.action_id = p_action_id and ar.registration_status = 'confirmed'
          and coalesce(nullif(btrim(pp.display_name), ''), nullif(btrim(pp.handle), '')) is not null
        order by pp.display_name, pp.handle
        limit 100
      ) profiles), '[]'::jsonb);
    return;
  end if;

  return query
  select 0, coalesce((select jsonb_agg(jsonb_build_object(
      'displayName', coalesce(nullif(btrim(profiles.display_name), ''), nullif(btrim(profiles.handle), '')),
      'handle', nullif(btrim(profiles.handle), ''),
      'previousHandle', case when profiles.previous_handle_expires_at > v_now then profiles.previous_handle end,
      'previousHandleExpiresAt', case when profiles.previous_handle_expires_at > v_now then profiles.previous_handle_expires_at end,
      'avatarUrl', profiles.avatar_url
    ) order by profiles.display_name, profiles.handle)
    from (
      select pp.display_name, pp.handle, pp.avatar_url, p.previous_handle, p.previous_handle_expires_at
      from public.action_participants ap
      join public.action_participant_visibility_consents c
        on c.action_id = ap.action_id and c.user_id = ap.user_id
       and c.revoked_at is null and c.age_eligible
      join public.public_profiles pp on pp.id = ap.user_id
      join public.profiles p on p.id = pp.id
      where ap.action_id = p_action_id and ap.participation_status = 'confirmed'
        and coalesce(nullif(btrim(pp.display_name), ''), nullif(btrim(pp.handle), '')) is not null
      order by pp.display_name, pp.handle
      limit 100
    ) profiles), '[]'::jsonb);
end;
$$;

revoke all on function public.load_public_action_participant_visibility(uuid)
  from public, anon, authenticated;
grant execute on function public.load_public_action_participant_visibility(uuid)
  to service_role;

drop function public.read_organization_team_members(uuid, text);
create function public.read_organization_team_members(p_org uuid, p_actor text)
returns table (
  membership_id uuid,
  member_role text,
  state text,
  site_id uuid,
  is_self boolean,
  label text,
  previous_handle text,
  previous_handle_expires_at timestamptz,
  expires_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_role text; v_site uuid; v_now timestamptz := statement_timestamp();
begin
  v_role := public.organization_actor_role(p_org, p_actor);
  if v_role is null then raise exception using errcode = '42501', message = 'scope unavailable'; end if;
  select m.site_id into v_site from public.organization_memberships m
    where m.organization_id = p_org and m.clerk_user_id = p_actor and m.state = 'active';
  return query
    select m.id, m.member_role, m.state, m.site_id, (m.clerk_user_id = p_actor),
      coalesce(nullif(btrim(p.display_name), ''), 'Compte sans nom'),
      case when p.previous_handle_expires_at > v_now then p.previous_handle end,
      case when p.previous_handle_expires_at > v_now then p.previous_handle_expires_at end,
      m.expires_at
    from public.organization_memberships m
    left join public.profiles p on p.id = m.clerk_user_id
    where m.organization_id = p_org
      and (m.state = 'active' or (v_role = 'owner' and m.state = 'pending' and m.expires_at > v_now))
      and (v_role <> 'site_manager' or m.site_id = v_site)
    order by m.state, m.member_role, m.id
    limit 101;
end $$;
revoke all on function public.read_organization_team_members(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.read_organization_team_members(uuid, text)
  to service_role;
