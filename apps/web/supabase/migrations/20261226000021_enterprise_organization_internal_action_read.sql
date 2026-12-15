-- PURPOSE: authorize access to an internal Action without exposing organization tables.
-- AUTHORIZATION_BOUNDARY: verified active membership and the linked site's scope.
-- CALLER: server-side Action access checks, with the authenticated actor supplied by the server.
-- FAILURE_BEHAVIOR: return false for absent, revoked, foreign or mismatched scopes.
-- SEARCH_PATH: pinned; EXECUTE is restricted to service_role.
create function public.can_read_internal_organization_action(p_action uuid, p_actor text)
returns boolean language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select exists (
    select 1
    from public.action_organizations l
    join public.organizations o on o.id=l.organization_id
    join public.actions a on a.id=l.action_id
    join public.organization_memberships m on m.organization_id=o.id and m.clerk_user_id=p_actor and m.state='active'
    where l.action_id=p_action
      and public.organization_actor_role(o.id,p_actor) in ('owner','manager','site_manager','member')
      and (m.site_id is null or m.site_id=l.site_id)
      and a.organizer_type=public.organization_organizer_type(o.id) and a.organizer_id=o.organizer_ref
      and a.access_mode='internal' and a.moderation_visibility='visible' and a.cancelled_at is null
      and a.status not in ('cancelled','rejected')
      and coalesce(a.review_state,'not_required') in ('not_required','approved')
      and coalesce(a.data_provenance,'unknown')<>'test'
  )
$$;
revoke all on function public.can_read_internal_organization_action(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.can_read_internal_organization_action(uuid,text) to service_role;
