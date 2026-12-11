-- PURPOSE: resolve the private organizer reference without granting direct table access.
-- CALLER: server-side organization action creation after the workspace has been authorized.
-- AUTHORIZATION_BOUNDARY: service_role only; the active Clerk membership and requested site are rechecked here.
-- IDEMPOTENCY: read-only identity resolution; repeated calls return the same accepted organization reference.
-- ATOMICITY: read-only function; no persistent state is changed.
-- FAILURE_BEHAVIOR: unavailable organizations, inactive members, or invalid sites raise 42501.
-- SEARCH_PATH: fixed to public, pg_temp; the actor-role helper remains private.
-- GRANTS: service_role only.

create function public.resolve_organization_action_ref(p_org uuid, p_actor text, p_site uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
  v_member_site uuid;
  v_organizer_ref text;
begin
  v_role := public.organization_actor_role(p_org, p_actor);
  if v_role is null or v_role not in ('owner', 'manager', 'site_manager') then
    raise exception using errcode = '42501', message = 'organization unavailable';
  end if;

  select site_id into v_member_site
    from public.organization_memberships
   where organization_id = p_org
     and clerk_user_id = p_actor
     and state = 'active';

  if (v_role = 'site_manager' and v_member_site is distinct from p_site)
     or (p_site is not null and not exists (
       select 1
         from public.organization_sites
        where organization_id = p_org
          and id = p_site
          and archived_at is null
     )) then
    raise exception using errcode = '42501', message = 'organization unavailable';
  end if;

  select organizer_ref into v_organizer_ref
    from public.organizations
   where id = p_org;
  if v_organizer_ref is null then
    raise exception using errcode = '42501', message = 'organization unavailable';
  end if;

  return v_organizer_ref;
end;
$$;

revoke all on function public.resolve_organization_action_ref(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.resolve_organization_action_ref(uuid, text, uuid) to service_role;
