-- PURPOSE: Add organization-member-only access to enterprise collections.
-- CALLER: Existing Action creation and server participation owners; service_role RPC only.
-- AUTHORIZATION_BOUNDARY: active organization membership, enabled mandate, exact action link and site scope are rechecked in PostgreSQL.
-- IDEMPOTENCY: registration is unique by action/user; repeated join and cancellation return the persisted state.
-- ATOMICITY: organization, membership, action association and registration are locked in one transaction; revocation uses the same organization lock.
-- FAILURE_BEHAVIOR: absent/foreign scope raises 42501; closed actions reject joins; no historical registration is deleted by access-mode changes.
-- SEARCH_PATH: pinned to public, pg_catalog.
-- GRANTS: browser roles cannot call the mutation RPC.

alter table public.actions drop constraint if exists actions_access_mode_check;
alter table public.actions add constraint actions_access_mode_check
  check (access_mode in ('public', 'invite_link', 'internal'));

create index if not exists actions_access_mode_internal_idx
  on public.actions (action_date, event_start_time)
  where access_mode = 'internal';

-- PUBLIC CONTRACT: Internal actions must never be treated as public merely because
-- they are not invite_link; retain the existing timestamp semantics for public actions.
create or replace function public.is_public_open_action_need(p_need_id uuid)
returns boolean language sql stable security invoker
set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.action_needs n join public.actions a on a.id = n.action_id
    where n.id = p_need_id and n.status = 'open'
      and (n.expires_at is null or n.expires_at >= now())
      and coalesce(a.access_mode, 'public') = 'public'
      and public.is_public_future_pre_action(a.action_phase,a.published_at,a.moderation_visibility,a.status,a.action_date,a.event_start_time)
      and (a.review_state is null or a.review_state in ('not_required','approved'))
  );
$$;
revoke all on function public.is_public_open_action_need(uuid) from public, anon, authenticated;
grant execute on function public.is_public_open_action_need(uuid) to service_role;

create or replace function public.capture_action_public_visibility_timestamps()
returns trigger language plpgsql security invoker
set search_path = pg_catalog, public as $$
declare
  v_old_public boolean := false;
  v_new_public boolean := false;
  v_old_result_public boolean := false;
  v_new_result_public boolean := false;
begin
  if tg_op = 'UPDATE' then
    new.public_visibility_started_at := old.public_visibility_started_at;
    new.results_published_at := old.results_published_at;
    v_old_public := coalesce(old.access_mode,'public') = 'public'
      and old.published_at is not null and coalesce(old.moderation_visibility,'visible') = 'visible'
      and coalesce(old.review_state,'not_required') in ('not_required','approved')
      and public.is_public_future_pre_action_reviewed(coalesce(old.action_phase,'post_action_complete'),old.published_at,
        coalesce(old.moderation_visibility,'visible'),old.status,coalesce(old.review_state,'not_required'),old.action_date,old.event_start_time);
    v_old_result_public := coalesce(old.access_mode,'public') = 'public'
      and old.published_at is not null and coalesce(old.moderation_visibility,'visible') = 'visible'
      and coalesce(old.review_state,'not_required') in ('not_required','approved')
      and coalesce(old.action_phase,'post_action_complete') = 'post_action_complete' and old.status = 'approved';
  end if;
  v_new_public := coalesce(new.access_mode,'public') = 'public'
    and new.published_at is not null and coalesce(new.moderation_visibility,'visible') = 'visible'
    and coalesce(new.review_state,'not_required') in ('not_required','approved')
    and public.is_public_future_pre_action_reviewed(coalesce(new.action_phase,'post_action_complete'),new.published_at,
      coalesce(new.moderation_visibility,'visible'),new.status,coalesce(new.review_state,'not_required'),new.action_date,new.event_start_time);
  v_new_result_public := coalesce(new.access_mode,'public') = 'public'
    and new.published_at is not null and coalesce(new.moderation_visibility,'visible') = 'visible'
    and coalesce(new.review_state,'not_required') in ('not_required','approved')
    and coalesce(new.action_phase,'post_action_complete') = 'post_action_complete' and new.status = 'approved';
  if new.public_visibility_started_at is null and v_new_public and (tg_op = 'INSERT' or not v_old_public) then
    new.public_visibility_started_at := now();
  end if;
  if new.results_published_at is null and v_new_result_public and (tg_op = 'INSERT' or not v_old_result_public) then
    new.results_published_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.capture_action_public_visibility_timestamps() from public, anon, authenticated;
grant execute on function public.capture_action_public_visibility_timestamps() to service_role;

-- Organization workspace projection: internal collections are visible only after
-- this function has checked the actor's current membership and site scope.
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
          and a.organizer_type='company' and a.status='approved' and a.action_phase='post_action_complete'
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
      and a.organizer_type='company' and a.organizer_id=(select o.organizer_ref from public.organizations o where o.id=p_org)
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
revoke all on function public.read_organization_member_collections(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.read_organization_member_collections(uuid,text,integer) to service_role;

-- Internal actions must remain attached to one verified organization. A deferred
-- constraint permits the existing atomic create_action_with_relations owner to
-- insert the action and link it later in the same transaction.
create or replace function public.require_internal_action_organization_link()
returns trigger language plpgsql security definer
set search_path = public, pg_catalog as $$
begin
  if exists (select 1 from public.actions a where a.id = new.id and a.access_mode = 'internal')
    and not exists (select 1 from public.action_organizations l where l.action_id = new.id)
  then
    raise exception using errcode = '23514', message = 'internal action requires an organization link';
  end if;
  return null;
end;
$$;
revoke all on function public.require_internal_action_organization_link() from public, anon, authenticated, service_role;
drop trigger if exists actions_internal_organization_link_required on public.actions;
create constraint trigger actions_internal_organization_link_required
  after insert or update of access_mode on public.actions
  deferrable initially deferred
  for each row execute function public.require_internal_action_organization_link();

create or replace function public.prevent_internal_action_detachment()
returns trigger language plpgsql security definer
set search_path = public, pg_catalog as $$
begin
  if exists (select 1 from public.actions a where a.id = old.action_id and a.access_mode = 'internal') then
    raise exception using errcode = '23514', message = 'internal action cannot be detached from its organization';
  end if;
  return old;
end;
$$;
revoke all on function public.prevent_internal_action_detachment() from public, anon, authenticated, service_role;
drop trigger if exists action_organizations_prevent_internal_detachment on public.action_organizations;
create trigger action_organizations_prevent_internal_detachment
  before delete on public.action_organizations
  for each row execute function public.prevent_internal_action_detachment();

create or replace function public.mutate_internal_action_registration(
  p_action_id uuid,
  p_organization_id uuid,
  p_actor_id text,
  p_operation text,
  p_status text default null,
  p_source text default null
)
returns table (
  action_id uuid,
  created_at timestamptz,
  registered_at timestamptz,
  updated_at timestamptz,
  registration_status text,
  registration_source text,
  registration_cancellation_reason text,
  manual_invitation_version integer,
  already_cancelled boolean
)
language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_role text;
  v_member_site uuid;
  v_action_site uuid;
  v_registration public.action_registrations%rowtype;
  v_already_cancelled boolean := false;
begin
  if nullif(btrim(p_actor_id), '') is null or p_operation is null or p_operation not in ('join', 'cancel') then
    raise exception using errcode = '22023', message = 'invalid internal registration request';
  end if;
  if p_operation = 'join' and (p_status is null or p_status not in ('pending', 'confirmed') or p_source is null or p_source not in ('group_form', 'admin_override')) then
    raise exception using errcode = '22023', message = 'invalid internal registration state';
  end if;

  -- Revocation and attachment mutations take this same organization lock.
  perform public.organization_lock_enabled(p_organization_id);
  v_role := public.organization_actor_role(p_organization_id, p_actor_id);
  if v_role is null then raise exception using errcode = '42501', message = 'scope unavailable'; end if;
  select m.site_id into v_member_site
    from public.organization_memberships m
   where m.organization_id = p_organization_id and m.clerk_user_id = p_actor_id and m.state = 'active'
   for share;
  if not found then raise exception using errcode = '42501', message = 'scope unavailable'; end if;

  select l.site_id into v_action_site
    from public.action_organizations l
    join public.actions a on a.id = l.action_id
    join public.organizations o on o.id = l.organization_id
   where l.organization_id = p_organization_id and l.action_id = p_action_id
     and a.organizer_type = 'company' and a.organizer_id = o.organizer_ref
     and (a.access_mode = 'internal' or p_operation = 'cancel')
     and a.moderation_visibility = 'visible'
     and a.cancelled_at is null and a.status in ('pending', 'approved')
     and coalesce(a.review_state, 'not_required') in ('not_required', 'approved')
     and coalesce(a.data_provenance, 'unknown') <> 'test'
   for share of l, a;
  if not found or (v_role = 'site_manager' and v_member_site is distinct from v_action_site) then
    raise exception using errcode = '42501', message = 'scope unavailable';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_action_id::text || ':' || p_actor_id, 0));
  select * into v_registration from public.action_registrations r
   where r.action_id = p_action_id and r.user_id = p_actor_id for update;

  if p_operation = 'join' then
    if not exists (
      select 1 from public.actions a where a.id = p_action_id
        and a.action_phase = 'pre_action' and a.published_at is not null
        and (a.action_date > (now() at time zone 'Europe/Paris')::date
          or (a.action_date = (now() at time zone 'Europe/Paris')::date
            and a.event_start_time > (now() at time zone 'Europe/Paris')::time))
    ) then raise exception using errcode = 'P0001', message = 'internal action is not open for registration'; end if;
    if v_registration.id is null then
      insert into public.action_registrations(action_id, user_id, registered_at, registration_status, registration_source)
      values(p_action_id, p_actor_id, timezone('utc', now()), p_status, p_source)
      returning * into v_registration;
    elsif v_registration.registration_status = 'cancelled' then
      update public.action_registrations r set registered_at = timezone('utc', now()),
        registration_status = p_status, registration_source = p_source,
        registration_cancellation_reason = null
       where r.id = v_registration.id returning * into v_registration;
    end if;
  else
    if v_registration.id is null then raise exception using errcode = 'P0002', message = 'registration unavailable'; end if;
    if v_registration.registration_status = 'cancelled' then
      v_already_cancelled := true;
    else
      update public.action_registrations r set registration_status = 'cancelled',
        registration_cancellation_reason = case when r.registration_source <> 'manual_add' then null
          when r.registration_status = 'confirmed' then 'accepted_cancelled'
          when r.registration_status = 'pending' then 'recipient_rejected' else null end
       where r.id = v_registration.id returning * into v_registration;
    end if;
  end if;
  return query select v_registration.action_id, v_registration.created_at,
    v_registration.registered_at, v_registration.updated_at,
    v_registration.registration_status, v_registration.registration_source,
    v_registration.registration_cancellation_reason, v_registration.manual_invitation_version,
    v_already_cancelled;
end;
$$;
revoke all on function public.mutate_internal_action_registration(uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.mutate_internal_action_registration(uuid, uuid, text, text, text, text) to service_role;
