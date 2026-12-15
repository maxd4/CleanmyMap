-- Resolve the organizer type from the accepted organization evidence, never client input.
create function public.organization_organizer_type(p_org uuid)
returns text language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
 select case when p.organization_type='association' then 'association' else 'company' end
 from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
 join public.partner_onboarding_requests p on p.id=e.source_request_id where o.id=p_org
$$;
revoke all on function public.organization_organizer_type(uuid) from public,anon,authenticated,service_role;

create or replace function public.link_organization_action(p_org uuid,p_actor text,p_action uuid,p_site uuid,p_request uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_role text; v_actor_site uuid; v_payload jsonb; v_ref text; v_link public.action_organizations%rowtype;
begin
  perform public.organization_lock_enabled(p_org);
  v_role:=public.organization_actor_role(p_org,p_actor);
  if coalesce(v_role,'') not in ('owner','manager','site_manager') then raise exception using errcode='42501',message='manager required'; end if;
  select site_id into v_actor_site from public.organization_memberships where organization_id=p_org and clerk_user_id=p_actor;
  if v_role='site_manager' and p_site is distinct from v_actor_site then raise exception using errcode='42501',message='site unavailable'; end if;
  if p_site is not null and not exists(select 1 from public.organization_sites where organization_id=p_org and id=p_site and archived_at is null)
    then raise exception using errcode='42501',message='site unavailable'; end if;
  select organizer_ref into v_ref from public.organizations where id=p_org;
  perform 1 from public.actions a where a.id=p_action and a.organizer_type=public.organization_organizer_type(p_org) and a.organizer_id=v_ref
    and a.cancelled_at is null and a.status not in ('rejected','cancelled') and a.moderation_visibility='visible'
    and coalesce(a.data_provenance,'unknown') <> 'test'
    and (a.created_by_clerk_id=p_actor or exists(select 1 from public.action_organizers ao where ao.action_id=a.id and ao.organizer_clerk_id=p_actor))
    for update of a;
  if not found then raise exception using errcode='42501',message='action unavailable'; end if;
  v_payload:=jsonb_build_object('action',p_action,'site',p_site);
  if public.organization_audit_replay(p_request,p_org,p_actor,'link_action',v_payload) then return; end if;
  insert into public.action_organizations(action_id,organization_id,site_id,linked_by_clerk_id) values(p_action,p_org,p_site,p_actor)
    on conflict(action_id) do nothing;
  select * into v_link from public.action_organizations where action_id=p_action;
  if v_link.organization_id<>p_org or v_link.site_id is distinct from p_site then raise exception using errcode='42501',message='action unavailable'; end if;
  insert into public.organization_audit(request_id,organization_id,actor_clerk_id,operation,payload)
    values(p_request,p_org,p_actor,'link_action',v_payload);
end $$;

create or replace function public.read_organization_workspace(p_org uuid,p_actor text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_role text; v_site uuid; v_name text; v_ref text; v_members jsonb; v_sites jsonb; v_campaigns jsonb;
  v_actions jsonb; v_candidates jsonb; v_has_more boolean; v_candidates_more boolean;
begin
  v_role:=public.organization_actor_role(p_org,p_actor);
  if v_role is null then raise exception using errcode='42501',message='scope unavailable'; end if;
  if p_offset is null or p_offset not between 0 and 10000 then raise exception using errcode='22023',message='invalid page'; end if;
  select m.site_id into v_site from public.organization_memberships m where m.organization_id=p_org and m.clerk_user_id=p_actor;
  select p.organization_name,o.organizer_ref into v_name,v_ref
    from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id where o.id=p_org;
  v_members:='[]'; v_sites:='[]'; v_campaigns:='[]'; v_actions:='[]'; v_candidates:='[]';
  v_has_more:=false; v_candidates_more:=false;
  if v_role='owner' then
    -- Membership metadata is private to the owner; profile label is a display projection only.
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into v_members from (
      select m.id,m.member_role,m.state,m.site_id,m.clerk_user_id=p_actor as is_self,
        coalesce(nullif(btrim(p.display_name),''),'Compte sans nom') as label,m.expires_at
      from public.organization_memberships m left join public.profiles p on p.id=m.clerk_user_id
      where m.organization_id=p_org and m.state in ('active','pending')
      order by m.state,m.member_role,m.id limit 101
    ) x;
  end if;
  if v_role in ('owner','manager','site_manager') then
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into v_sites from (
      select s.id,s.name,s.archived_at from public.organization_sites s
        where s.organization_id=p_org and (v_site is null or s.id=v_site) order by s.name,s.id limit 101
    ) x;
    with rows as (
      select a.id,a.action_date,a.action_phase,a.status,l.site_id,
        coalesce(nullif(btrim(a.preparation_data->>'actionTitle'),''),a.location_label,'Action') as title,
        (a.created_by_clerk_id=p_actor or exists(select 1 from public.action_organizers ao where ao.action_id=a.id and ao.organizer_clerk_id=p_actor)) as can_manage
      from public.action_organizations l join public.actions a on a.id=l.action_id
      where l.organization_id=p_org and (v_site is null or l.site_id=v_site)
        and a.organizer_type=public.organization_organizer_type(p_org) and a.organizer_id=v_ref and coalesce(a.data_provenance,'unknown')<>'test'
        and a.moderation_visibility='visible' and a.cancelled_at is null and a.status not in ('cancelled','rejected')
        and coalesce(a.review_state,'not_required') in ('not_required','approved')
      order by a.action_date desc,a.id desc offset p_offset limit 101
    )
    select coalesce(jsonb_agg(to_jsonb(rows) order by rows.action_date desc,rows.id desc),'[]'),count(*)>100
      into v_actions,v_has_more from rows;
    if v_has_more then v_actions:=v_actions-100; end if;
    with rows as (
      select a.id,a.action_date,a.action_phase,a.status,
        coalesce(nullif(btrim(a.preparation_data->>'actionTitle'),''),a.location_label,'Action') as title
      from public.actions a
      where a.organizer_type=public.organization_organizer_type(p_org) and a.organizer_id=v_ref and a.moderation_visibility='visible'
        and a.cancelled_at is null and a.status not in ('rejected','cancelled') and coalesce(a.data_provenance,'unknown')<>'test'
        and (a.created_by_clerk_id=p_actor or exists(select 1 from public.action_organizers ao where ao.action_id=a.id and ao.organizer_clerk_id=p_actor))
        and not exists(select 1 from public.action_organizations l where l.action_id=a.id)
      order by a.action_date desc,a.id desc limit 101
    )
    select coalesce(jsonb_agg(to_jsonb(rows) order by rows.action_date desc,rows.id desc),'[]'),count(*)>100
      into v_candidates,v_candidates_more from rows;
    if v_candidates_more then v_candidates:=v_candidates-100; end if;
  end if;
  if v_role in ('owner','manager') then
    select coalesce(jsonb_agg(to_jsonb(x)),'[]') into v_campaigns from (
      select c.id,c.title,c.starts_on,c.ends_on,c.target_actions,c.state,
        (select count(*) from public.organization_campaign_actions ca join public.actions a on a.id=ca.action_id
          join public.action_organizations l on l.action_id=a.id and l.organization_id=p_org
          where ca.campaign_id=c.id and ca.organization_id=p_org and a.organizer_id=v_ref and a.organizer_type=public.organization_organizer_type(p_org)
            and a.status='approved' and a.action_phase='post_action_complete' and a.published_at is not null and a.cancelled_at is null
            and a.moderation_visibility='visible' and coalesce(a.review_state,'not_required') in ('not_required','approved')
            and coalesce(a.data_provenance,'unknown')<>'test' and a.action_date between c.starts_on and c.ends_on
            and a.access_mode in ('public','invite_link')) as completed_actions
      from public.organization_campaigns c where c.organization_id=p_org order by c.starts_on desc,c.id limit 101
    ) x;
  end if;
  return jsonb_build_object('id',p_org,'name',v_name,'role',v_role,'site_id',v_site,
    'members',v_members,'sites',v_sites,'campaigns',v_campaigns,'actions',v_actions,
    'actions_has_more',v_has_more,'link_candidates',v_candidates,'candidates_has_more',v_candidates_more);
end $$;

create or replace function public.organization_report_action_ids(
  p_org uuid,
  p_actor text,
  p_site uuid,
  p_campaign uuid,
  p_from date,
  p_to date,
  p_limit integer
)
returns table(action_id uuid)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_role text; v_site uuid;
begin
  v_role:=public.organization_actor_role(p_org,p_actor);
  if coalesce(v_role,'') not in ('owner','manager','site_manager','member') then raise exception using errcode='42501',message='scope unavailable'; end if;
  select m.site_id into v_site from public.organization_memberships m where m.organization_id=p_org and m.clerk_user_id=p_actor;
  if (v_role='site_manager' and p_site is not null and p_site<>v_site) or (v_role='site_manager' and p_campaign is not null)
     then raise exception using errcode='42501',message='scope unavailable'; end if;
  if p_site is not null and not exists(select 1 from public.organization_sites s where s.organization_id=p_org and s.id=p_site) then raise exception using errcode='42501',message='scope unavailable'; end if;
  if p_campaign is not null and not exists(select 1 from public.organization_campaigns c where c.organization_id=p_org and c.id=p_campaign) then raise exception using errcode='42501',message='scope unavailable'; end if;
  if p_from is null or p_to is null or p_from>p_to or p_to-p_from>3660 or p_limit is null or p_limit not between 1 and 1001
    then raise exception using errcode='22023',message='invalid scope'; end if;
  return query
    with eligible_scope(action_id, site_id, source) as (
      select l.action_id, l.site_id, 'verified_primary'::text
      from public.action_organizations l
      join public.organizations o on o.id=l.organization_id
      join public.actions a on a.id=l.action_id
      where l.organization_id=p_org and a.organizer_type=public.organization_organizer_type(p_org) and a.organizer_id=o.organizer_ref
      union
      select a.id, null::uuid, 'declared_coorganizer'::text
      from public.organizations o
      join public.actions a on true
      cross join lateral jsonb_array_elements(case
        when jsonb_typeof(a.preparation_data #> '{organizationalRelations,coorganizers}')='array'
          then a.preparation_data #> '{organizationalRelations,coorganizers}'
        else '[]'::jsonb end) as coorganizer(value)
      where o.id=p_org
        and coorganizer.value->>'organizerId'=o.organizer_ref
        and coorganizer.value->>'name' is not null
    )
    select a.id
    from eligible_scope l
    join public.actions a on a.id=l.action_id
    where (v_role<>'site_manager' or l.site_id=v_site)
      and (p_site is null or l.site_id=p_site)
      and (p_campaign is null or exists(select 1 from public.organization_campaign_actions c where c.organization_id=p_org and c.campaign_id=p_campaign and c.action_id=a.id))
      and a.status='approved'
      and a.action_phase='post_action_complete'
      and a.published_at is not null
      and a.moderation_visibility='visible'
      and a.cancelled_at is null
      and coalesce(a.review_state,'not_required') in ('not_required','approved')
      and coalesce(a.data_provenance,'unknown') <> 'test'
      and a.access_mode in ('public','invite_link')
      and a.action_date>=p_from and a.action_date<=p_to
    group by a.id,a.action_date
    order by a.action_date desc,a.id desc
    limit p_limit;
end $$;

create or replace function public.read_organization_member_collections(p_org uuid,p_actor text,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_role text; v_site uuid; v_name text; v_sites jsonb; v_campaigns jsonb; v_actions jsonb; v_has_more boolean;
begin
  v_role:=public.organization_actor_role(p_org,p_actor);
  if v_role is distinct from 'member' then raise exception using errcode='42501',message='scope unavailable'; end if;
  if p_offset is null or p_offset not between 0 and 10000 then raise exception using errcode='22023',message='invalid page'; end if;
  select m.site_id into v_site from public.organization_memberships m
    where m.organization_id=p_org and m.clerk_user_id=p_actor and m.state='active';
  select p.organization_name into v_name from public.organizations o
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id where o.id=p_org;
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into v_sites from (
    select s.id,s.name,s.archived_at from public.organization_sites s
    where s.organization_id=p_org and (v_site is null or s.id=v_site) order by s.name,s.id limit 101
  ) x;
  select coalesce(jsonb_agg(to_jsonb(x)),'[]') into v_campaigns from (
    select c.id,c.title,c.starts_on,c.ends_on,c.target_actions,c.state,
      (select count(*) from public.organization_campaign_actions ca
        join public.actions a on a.id=ca.action_id
        join public.action_organizations l on l.action_id=a.id and l.organization_id=p_org
        where ca.campaign_id=c.id and ca.organization_id=p_org
          and a.organizer_id=(select o.organizer_ref from public.organizations o where o.id=p_org)
          and a.organizer_type=public.organization_organizer_type(p_org) and a.status='approved' and a.action_phase='post_action_complete'
          and a.published_at is not null and a.cancelled_at is null and a.moderation_visibility='visible'
          and coalesce(a.review_state,'not_required') in ('not_required','approved')
          and coalesce(a.data_provenance,'unknown')<>'test' and a.action_date between c.starts_on and c.ends_on
          and a.access_mode in ('public','invite_link','internal')) as completed_actions
    from public.organization_campaigns c where c.organization_id=p_org and c.state in ('active','completed')
    order by c.starts_on desc,c.id limit 101
  ) x;
  with rows as (
    select a.id,a.action_date,a.action_phase,a.status,l.site_id,
      coalesce(nullif(btrim(a.preparation_data->>'actionTitle'),''),a.location_label,'Action') as title,
      (a.created_by_clerk_id=p_actor or exists(select 1 from public.action_organizers ao where ao.action_id=a.id and ao.organizer_clerk_id=p_actor)) as can_manage
    from public.action_organizations l join public.actions a on a.id=l.action_id
    where l.organization_id=p_org and (v_site is null or l.site_id=v_site)
      and a.organizer_type=public.organization_organizer_type(p_org) and a.organizer_id=(select o.organizer_ref from public.organizations o where o.id=p_org)
      and a.moderation_visibility='visible' and a.cancelled_at is null and a.status not in ('cancelled','rejected')
      and coalesce(a.review_state,'not_required') in ('not_required','approved')
      and coalesce(a.data_provenance,'unknown')<>'test' and a.access_mode in ('public','invite_link','internal')
    order by a.action_date desc,a.id desc offset p_offset limit 101
  ) select coalesce(jsonb_agg(to_jsonb(rows) order by rows.action_date desc,rows.id desc),'[]'),count(*)>100
      into v_actions,v_has_more from rows;
  if v_has_more then v_actions:=v_actions-100; end if;
  return jsonb_build_object('id',p_org,'name',v_name,'role',v_role,'site_id',v_site,
    'sites',v_sites,'campaigns',v_campaigns,'actions',v_actions,'actions_has_more',v_has_more,
    'link_candidates','[]'::jsonb,'candidates_has_more',false);
end $$;
