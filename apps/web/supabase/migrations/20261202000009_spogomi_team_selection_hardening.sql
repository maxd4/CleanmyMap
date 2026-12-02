-- PURPOSE: harden collective applications, preserve questionnaire snapshots, and audit roster conversion.
-- FORWARD_ONLY: replaces the contracts introduced by 20261202000003 without rewriting history.
-- SECURITY: private application and photo data remain service-role / organizer only.

alter table public.spogomi_team_applications
  add column questionnaire_version text,
  add column questionnaire_snapshot jsonb,
  add column withdrawal_reason text,
  add column challenge_photo_delete_after timestamptz not null default (now() + interval '24 months'),
  add column challenge_photo_deleted_at timestamptz;

update public.spogomi_team_applications
set questionnaire_version = 'legacy-unavailable', questionnaire_snapshot = '[]'::jsonb
where questionnaire_version is null;

alter table public.spogomi_team_applications
  alter column questionnaire_version set not null,
  alter column questionnaire_snapshot set not null,
  add constraint spogomi_team_application_questionnaire_snapshot_object
    check (jsonb_typeof(questionnaire_snapshot) = 'array');

create table public.spogomi_team_application_roster_members (
  application_id uuid not null references public.spogomi_team_applications(id) on delete restrict,
  member_ordinal smallint not null check (member_ordinal between 1 and 3),
  declared_member_id text not null,
  declared_name text not null,
  participant_id uuid references public.spogomi_participants(id) on delete set null,
  team_id uuid not null references public.spogomi_teams(id) on delete restrict,
  converted_at timestamptz not null default now(),
  primary key (application_id, member_ordinal),
  unique (application_id, declared_member_id)
);
alter table public.spogomi_team_application_roster_members enable row level security;
revoke all on public.spogomi_team_application_roster_members from public, anon, authenticated, service_role;
grant select, insert on public.spogomi_team_application_roster_members to service_role;
create policy spogomi_team_application_roster_members_service on public.spogomi_team_application_roster_members
  for all to service_role using (true) with check (true);

-- Historical conversions are mapped where their private roster still resolves by declared name.
insert into public.spogomi_team_application_roster_members(application_id,member_ordinal,declared_member_id,declared_name,participant_id,team_id)
select app.id, member.ordinality::smallint, member.value->>'memberId', btrim(member.value->>'name'), participant.id, app.selected_team_id
from public.spogomi_team_applications app
cross join lateral jsonb_array_elements(app.members) with ordinality member(value,ordinality)
join lateral (
  select participant.id from public.spogomi_participants participant
  where participant.event_id=app.event_id and participant.team_id=app.selected_team_id
    and participant.registration_status='registered'
    and public.spogomi_normalize_team_public_name(participant.display_name)=public.spogomi_normalize_team_public_name(member.value->>'name')
  order by participant.created_at desc limit 1
) participant on true
where app.status='converted' and app.selected_team_id is not null
  and not exists(select 1 from public.spogomi_team_application_roster_members existing where existing.application_id=app.id);

create or replace function public.spogomi_guard_team_selection_application()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_event public.spogomi_events%rowtype; v_config public.spogomi_team_selection_config%rowtype;
begin
  select * into v_event from public.spogomi_events where id=new.event_id;
  select * into v_config from public.spogomi_team_selection_config where event_id=new.event_id and enabled;
  if not found or v_event.public_visibility <> 'published' or v_event.state <> 'registration_open'
    or coalesce(v_event.regulation_config #>> '{registrationPolicy,directRegistrationOpen}', 'false') <> 'true' then
    raise exception using errcode='23514', message='spogomi_team_application_period_closed';
  end if;
  if exists(select 1 from public.spogomi_team_applications previous where previous.event_id=new.event_id
    and previous.referrer_clerk_id=new.referrer_clerk_id and previous.status='converted') then
    raise exception using errcode='23505', message='spogomi_team_application_already_converted';
  end if;
  new.questionnaire_version := 'team-selection-' || v_config.revision::text;
  new.questionnaire_snapshot := v_config.questions;
  return new;
end; $$;
revoke all on function public.spogomi_guard_team_selection_application() from public,anon,authenticated,service_role;
drop trigger if exists spogomi_team_application_open_period_guard on public.spogomi_team_applications;
create trigger spogomi_team_application_open_period_guard before insert on public.spogomi_team_applications
for each row execute function public.spogomi_guard_team_selection_application();

create or replace function public.spogomi_freeze_team_application_questionnaire()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if new.questionnaire_version is distinct from old.questionnaire_version
    or new.questionnaire_snapshot is distinct from old.questionnaire_snapshot
    or new.challenge_version is distinct from old.challenge_version
    or new.challenge_duration_minutes is distinct from old.challenge_duration_minutes then
    raise exception using errcode='23514', message='spogomi_team_application_questionnaire_is_immutable';
  end if;
  return new;
end; $$;
revoke all on function public.spogomi_freeze_team_application_questionnaire() from public,anon,authenticated,service_role;
create trigger spogomi_team_application_questionnaire_immutable before update on public.spogomi_team_applications
for each row execute function public.spogomi_freeze_team_application_questionnaire();

create or replace function public.spogomi_guard_team_selection_capacity_update()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_selected integer;
begin
  if new.maximum_selected_teams is distinct from old.maximum_selected_teams and new.maximum_selected_teams is not null then
    select count(*) into v_selected from public.spogomi_team_applications
    where event_id=old.event_id and status in ('selected','converted');
    if new.maximum_selected_teams < v_selected then
      raise exception using errcode='23514', message='spogomi_team_selection_capacity_below_existing_selections';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.spogomi_guard_team_selection_capacity_update() from public,anon,authenticated,service_role;
drop trigger if exists spogomi_team_selection_capacity_update_guard on public.spogomi_team_selection_config;
create trigger spogomi_team_selection_capacity_update_guard before update on public.spogomi_team_selection_config
for each row execute function public.spogomi_guard_team_selection_capacity_update();

create or replace function public.spogomi_capture_team_application_roster_members()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_member jsonb; v_ordinal smallint:=0; v_participant_id uuid;
begin
  if new.status='converted' and old.status is distinct from 'converted' and new.selected_team_id is not null then
    for v_member in select value from jsonb_array_elements(new.members) loop
      v_ordinal:=v_ordinal+1;
      select id into v_participant_id from public.spogomi_participants
      where event_id=new.event_id and team_id=new.selected_team_id
        and public.spogomi_normalize_team_public_name(display_name)=public.spogomi_normalize_team_public_name(v_member->>'name')
        and registration_status='registered'
        and not exists(select 1 from public.spogomi_team_application_roster_members mapped where mapped.application_id=new.id and mapped.participant_id=spogomi_participants.id)
      order by created_at desc limit 1;
      if v_participant_id is null then
        raise exception using errcode='23514', message='spogomi_team_application_roster_mapping_missing';
      end if;
      insert into public.spogomi_team_application_roster_members(application_id,member_ordinal,declared_member_id,declared_name,participant_id,team_id)
      values(new.id,v_ordinal,v_member->>'memberId',btrim(v_member->>'name'),v_participant_id,new.selected_team_id);
    end loop;
  end if;
  return new;
end; $$;
revoke all on function public.spogomi_capture_team_application_roster_members() from public,anon,authenticated,service_role;
drop trigger if exists spogomi_team_application_roster_mapping on public.spogomi_team_applications;
create trigger spogomi_team_application_roster_mapping after update of status,selected_team_id on public.spogomi_team_applications
for each row execute function public.spogomi_capture_team_application_roster_members();

create or replace function public.spogomi_withdraw_team_application(p_event_id uuid,p_application_id uuid,p_actor_clerk_id text)
returns boolean language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_app public.spogomi_team_applications%rowtype;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception using errcode='42501',message='spogomi_team_application_withdraw_forbidden'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  select * into v_app from public.spogomi_team_applications where id=p_application_id and event_id=p_event_id for update;
  if not found or v_app.referrer_clerk_id<>p_actor_clerk_id or v_app.status not in ('submitted','selected','waitlisted','converted') then return false; end if;
  if v_app.status='converted' then
    update public.spogomi_participants participant set registration_status='withdrawn',updated_at=now()
    from public.spogomi_team_application_roster_members member
    where member.application_id=v_app.id and member.participant_id=participant.id and participant.registration_status='registered';
  end if;
  update public.spogomi_team_applications set status='withdrawn',withdrawal_reason='Retrait par la personne référente',updated_at=now() where id=v_app.id;
  insert into public.spogomi_team_application_events(application_id,event_type,actor_clerk_id,details)
    values(v_app.id,'withdrawn',btrim(p_actor_clerk_id),jsonb_build_object('previousStatus',v_app.status,'releasedSelectedCapacity',v_app.status in ('selected','converted')));
  return true;
end; $$;

revoke all on function public.spogomi_withdraw_team_application(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.spogomi_withdraw_team_application(uuid,uuid,text) to service_role;

comment on table public.spogomi_team_application_roster_members is
  'Private durable mapping between each declared application member and the official participant place created during conversion.';
comment on column public.spogomi_team_applications.questionnaire_snapshot is
  'Immutable questions shown when this application was submitted; historical dossiers never read mutable current configuration.';

create or replace function public.spogomi_delete_expired_team_application_photos(p_limit integer default 100)
returns integer language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_deleted integer;
begin
  if coalesce(auth.role(),'') <> 'service_role' or p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception using errcode='42501',message='spogomi_team_application_photo_retention_forbidden';
  end if;
  with expired as (
    select id,challenge_photo_storage_path from public.spogomi_team_applications
    where challenge_photo_deleted_at is null and challenge_photo_delete_after <= now()
    order by challenge_photo_delete_after for update skip locked limit p_limit
  ), removed as (
    delete from storage.objects object using expired
    where object.bucket_id='spogomi-team-applications' and object.name=expired.challenge_photo_storage_path
    returning expired.id
  )
  update public.spogomi_team_applications app set challenge_photo_deleted_at=now(),challenge_photo_storage_path='expired/'||app.id::text
  where app.id in (select id from expired)
    and (select count(*) from removed) >= 0;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end; $$;
revoke all on function public.spogomi_delete_expired_team_application_photos(integer) from public,anon,authenticated;
grant execute on function public.spogomi_delete_expired_team_application_photos(integer) to service_role;
