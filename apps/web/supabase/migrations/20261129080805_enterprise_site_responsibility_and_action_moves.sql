-- PURPOSE: Complete existing multisite operations without duplicating organization/action data.
-- CALLER: Server-only organization service using service_role.
-- AUTHORIZATION_BOUNDARY: Active owner for membership assignment; active owner/manager for action moves.
-- IDEMPOTENCY: Stable request IDs replay the same audited command.
-- ATOMICITY: Relation update and audit insert commit or roll back together.
-- FAILURE_BEHAVIOR: Invalid, archived, foreign, or unauthorized scopes raise an error with no partial write.
-- SEARCH_PATH: Fixed to public, pg_temp.
-- GRANTS: Execute only for service_role.

-- Serialize identical request IDs before reading the audit row so concurrent
-- retries observe the committed result instead of racing on the unique key.
create or replace function public.organization_audit_replay(p_request uuid,p_org uuid,p_actor text,p_operation text,p_payload jsonb)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare previous public.organization_audit%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select * into previous from public.organization_audit where request_id=p_request;
  if found then
    if previous.organization_id=p_org and previous.actor_clerk_id=p_actor and previous.operation=p_operation and previous.payload=p_payload then return true; end if;
    raise exception using errcode='22023',message='request conflict';
  end if;
  return false;
end $$;
revoke all on function public.organization_audit_replay(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;

create function public.assign_organization_membership_site(
  p_org uuid, p_actor text, p_membership uuid, p_role text, p_site uuid, p_request uuid
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_membership public.organization_memberships%rowtype; v_payload jsonb;
begin
  perform public.organization_lock_enabled(p_org);
  if public.organization_actor_role(p_org,p_actor) is distinct from 'owner' then
    raise exception using errcode='42501',message='owner required';
  end if;
  if p_role not in ('manager','site_manager','member') or
    ((p_role='site_manager') is distinct from (p_site is not null)) then
    raise exception using errcode='22023',message='invalid assignment';
  end if;
  if p_site is not null and not exists (
    select 1 from public.organization_sites where organization_id=p_org and id=p_site and archived_at is null
  ) then raise exception using errcode='42501',message='site unavailable'; end if;
  v_payload:=jsonb_build_object('membership',p_membership,'role',p_role,'site',p_site);
  if public.organization_audit_replay(p_request,p_org,p_actor,'membership_assignment',v_payload) then return; end if;
  select * into v_membership from public.organization_memberships
    where id=p_membership and organization_id=p_org and state in ('active','pending') for update;
  if not found or v_membership.member_role='owner' then
    raise exception using errcode='42501',message='membership unavailable';
  end if;
  update public.organization_memberships set member_role=p_role,site_id=p_site,changed_at=now()
    where id=v_membership.id;
  insert into public.organization_audit(request_id,organization_id,actor_clerk_id,operation,payload)
    values(p_request,p_org,p_actor,'membership_assignment',v_payload);
end $$;

create function public.move_organization_action_site(
  p_org uuid, p_actor text, p_action uuid, p_site uuid, p_request uuid
) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_role text; v_payload jsonb;
begin
  perform public.organization_lock_enabled(p_org);
  v_role:=public.organization_actor_role(p_org,p_actor);
  if coalesce(v_role,'') not in ('owner','manager') then
    raise exception using errcode='42501',message='manager required';
  end if;
  if p_site is not null and not exists (
    select 1 from public.organization_sites where organization_id=p_org and id=p_site and archived_at is null
  ) then raise exception using errcode='42501',message='site unavailable'; end if;
  v_payload:=jsonb_build_object('action',p_action,'site',p_site);
  if public.organization_audit_replay(p_request,p_org,p_actor,'move_action',v_payload) then return; end if;
  perform 1 from public.action_organizations where organization_id=p_org and action_id=p_action for update;
  if not found then raise exception using errcode='42501',message='action unavailable'; end if;
  update public.action_organizations set site_id=p_site,linked_by_clerk_id=p_actor
    where organization_id=p_org and action_id=p_action and site_id is distinct from p_site;
  insert into public.organization_audit(request_id,organization_id,actor_clerk_id,operation,payload)
    values(p_request,p_org,p_actor,'move_action',v_payload);
end $$;

revoke all on function public.assign_organization_membership_site(uuid,text,uuid,text,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.move_organization_action_site(uuid,text,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.assign_organization_membership_site(uuid,text,uuid,text,uuid,uuid) to service_role;
grant execute on function public.move_organization_action_site(uuid,text,uuid,uuid,uuid) to service_role;

-- PURPOSE: Load linked campaign calendar entries only when the campaign panel is opened.
-- CALLER: Server-only organization service using service_role.
-- AUTHORIZATION_BOUNDARY: Active owner or manager of this organization only.
-- IDEMPOTENCY: Read-only projection keyed by canonical campaign and action IDs.
-- ATOMICITY: Single bounded read statement.
-- FAILURE_BEHAVIOR: Missing or insufficient scope raises 42501; results are capped at 100 per campaign.
-- SEARCH_PATH: Fixed to public, pg_temp.
-- GRANTS: Execute only for service_role.
create function public.read_organization_campaign_calendar(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_role text; v_calendar jsonb;
begin
  v_role:=public.organization_actor_role(p_org,p_actor);
  if coalesce(v_role,'') not in ('owner','manager') then
    raise exception using errcode='42501',message='scope unavailable';
  end if;
  select coalesce(jsonb_agg(calendar_row.calendar order by calendar_row.starts_on desc,calendar_row.id),'[]'::jsonb)
  into v_calendar from (
    select c.id,c.starts_on,jsonb_build_object(
    'campaign_id',c.id,
    'actions',coalesce((
      select jsonb_agg(to_jsonb(action_rows) order by action_rows.action_date,action_rows.id)
      from (
        select a.id,a.action_date,a.action_phase,a.status,l.site_id,
          coalesce(nullif(btrim(a.preparation_data->>'actionTitle'),''),a.location_label,'Action') as title
        from public.organization_campaign_actions rel
        join public.action_organizations l on l.action_id=rel.action_id and l.organization_id=rel.organization_id
        join public.actions a on a.id=rel.action_id
        where rel.organization_id=p_org and rel.campaign_id=c.id
          and a.organizer_type='company' and a.organizer_id=(select o.organizer_ref from public.organizations o where o.id=p_org)
          and a.moderation_visibility='visible' and a.cancelled_at is null and a.status not in ('cancelled','rejected')
          and coalesce(a.review_state,'not_required') in ('not_required','approved')
          and coalesce(a.data_provenance,'unknown')<>'test' and a.access_mode in ('public','invite_link')
        order by a.action_date,a.id limit 100
      ) action_rows
    ),'[]'::jsonb),
    'actions_has_more',exists(
      select 1 from public.organization_campaign_actions rel
      join public.action_organizations l on l.action_id=rel.action_id and l.organization_id=rel.organization_id
      join public.actions a on a.id=rel.action_id
      where rel.organization_id=p_org and rel.campaign_id=c.id
        and a.organizer_type='company' and a.organizer_id=(select o.organizer_ref from public.organizations o where o.id=p_org)
        and a.moderation_visibility='visible' and a.cancelled_at is null and a.status not in ('cancelled','rejected')
        and coalesce(a.review_state,'not_required') in ('not_required','approved')
        and coalesce(a.data_provenance,'unknown')<>'test' and a.access_mode in ('public','invite_link')
      order by a.action_date,a.id offset 100 limit 1
    )
    ) as calendar
    from public.organization_campaigns c where c.organization_id=p_org
    order by c.starts_on desc,c.id limit 101
  ) calendar_row;
  return v_calendar;
end $$;
revoke all on function public.read_organization_campaign_calendar(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.read_organization_campaign_calendar(uuid,text) to service_role;
