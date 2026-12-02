-- PURPOSE: optional collective team selection, organizer decisions, and roster conversion.
-- CALLER: authenticated API routes use service_role; actor ownership is checked in RPCs.
-- AUTHORIZATION_BOUNDARY: application and decision data are private; organizer checks are server-side.
-- IDEMPOTENCY: one active application per event/referrer; conversion is keyed to application id.
-- ATOMICITY: event row lock serializes decisions, capacity, identity verification and conversion.
-- FAILURE_BEHAVIOR: disabled by default; all missing configuration or stale revisions fail closed.
-- SEARCH_PATH: fixed; SECURITY INVOKER functions require service_role.
-- GRANTS: RPC execute restricted to service_role.

create table public.spogomi_team_selection_config (
  event_id uuid primary key references public.spogomi_events(id) on delete cascade,
  enabled boolean not null default false,
  maximum_selected_teams integer check (maximum_selected_teams is null or maximum_selected_teams > 0),
  questions jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 30),
  revision bigint not null default 1 check (revision > 0),
  updated_by_clerk_id text,
  updated_at timestamptz not null default now()
);

create table public.spogomi_team_applications (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.spogomi_events(id) on delete cascade,
  division_id uuid not null,
  application_number bigint generated always as identity,
  team_name text not null check (length(btrim(team_name)) between 1 and 80),
  referrer_clerk_id text not null check (length(btrim(referrer_clerk_id)) > 0),
  members jsonb not null check (jsonb_typeof(members) = 'array' and jsonb_array_length(members) = 3),
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  challenge_version text not null check (challenge_version = 'spogomi-team-challenge-v1'),
  challenge_duration_minutes integer not null check (challenge_duration_minutes = 30),
  challenge_photo_storage_path text not null,
  challenge_comment text not null check (length(btrim(challenge_comment)) between 1 and 500),
  members_consent_at timestamptz not null,
  members_consent_version text not null check (length(btrim(members_consent_version)) > 0),
  status text not null default 'submitted' check (status in ('submitted','selected','waitlisted','rejected','withdrawn','converted')),
  decision_revision bigint not null default 0 check (decision_revision >= 0),
  selected_team_id uuid,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (division_id, event_id) references public.spogomi_divisions(id, event_id) on delete cascade,
  unique (id, event_id, division_id)
);
create unique index spogomi_team_applications_one_active_referrer
  on public.spogomi_team_applications(event_id, referrer_clerk_id)
  where status in ('submitted','selected','waitlisted');
create index spogomi_team_applications_queue on public.spogomi_team_applications(event_id, submitted_at desc);

create table public.spogomi_team_application_decisions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null,
  event_id uuid not null,
  division_id uuid not null,
  decision_revision bigint not null check (decision_revision > 0),
  decision text not null check (decision in ('selected','waitlisted','rejected')),
  team_challenge_decision text not null check (team_challenge_decision in ('pending','approved','rejected')),
  team_challenge_reason text,
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  actor_clerk_id text not null check (length(btrim(actor_clerk_id)) > 0),
  decided_at timestamptz not null default now(),
  foreign key (application_id, event_id, division_id) references public.spogomi_team_applications(id, event_id, division_id) on delete cascade,
  check ((team_challenge_decision='pending' and team_challenge_reason is null) or (team_challenge_decision in ('approved','rejected') and length(btrim(coalesce(team_challenge_reason,''))) between 1 and 1000)),
  unique (application_id, decision_revision)
);
create table public.spogomi_team_application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.spogomi_team_applications(id) on delete cascade,
  event_type text not null check (event_type in ('submitted','decision','withdrawn','converted')),
  actor_clerk_id text not null check (length(btrim(actor_clerk_id)) > 0),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details)='object'),
  created_at timestamptz not null default now()
);
create index spogomi_team_application_events_history on public.spogomi_team_application_events(application_id,created_at,id);

alter table public.spogomi_team_selection_config enable row level security;
alter table public.spogomi_team_applications enable row level security;
alter table public.spogomi_team_application_decisions enable row level security;
alter table public.spogomi_team_application_events enable row level security;
revoke all on public.spogomi_team_selection_config, public.spogomi_team_applications, public.spogomi_team_application_decisions, public.spogomi_team_application_events from public, anon, authenticated, service_role;
grant select, insert, update on public.spogomi_team_selection_config to service_role;
grant select, insert, update on public.spogomi_team_applications to service_role;
grant select, insert on public.spogomi_team_application_decisions to service_role;
grant select, insert on public.spogomi_team_application_events to service_role;
create policy spogomi_team_selection_config_service on public.spogomi_team_selection_config for all to service_role using (true) with check (true);
create policy spogomi_team_applications_service on public.spogomi_team_applications for all to service_role using (true) with check (true);
create policy spogomi_team_application_decisions_service on public.spogomi_team_application_decisions for all to service_role using (true) with check (true);
create policy spogomi_team_application_events_service on public.spogomi_team_application_events for all to service_role using (true) with check (true);

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('spogomi-team-applications', 'spogomi-team-applications', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false, file_size_limit=5242880, allowed_mime_types=array['image/jpeg','image/png','image/webp'];

create or replace function public.spogomi_update_team_selection_config(
  p_event_id uuid, p_actor_clerk_id text, p_expected_revision bigint,
  p_enabled boolean, p_maximum_selected_teams integer, p_questions jsonb
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_revision bigint; v_question jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' or not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_selection_organizer_required'; end if;
  if p_enabled is null or p_expected_revision is null or (p_maximum_selected_teams is not null and p_maximum_selected_teams < 1) or jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions)>30 then raise exception using errcode='22023',message='spogomi_team_selection_config_invalid'; end if;
  if not exists(select 1 from public.spogomi_team_selection_config where event_id=p_event_id) and p_expected_revision<>0 then raise exception using errcode='40001',message='spogomi_team_selection_config_stale'; end if;
  if p_enabled and not exists(select 1 from public.spogomi_divisions where event_id=p_event_id and division_type='world_cup') then raise exception using errcode='22023',message='spogomi_team_selection_world_cup_division_required'; end if;
  if p_enabled and jsonb_array_length(p_questions)=0 then raise exception using errcode='22023',message='spogomi_team_selection_question_required'; end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(p_questions))<>jsonb_array_length(p_questions) then raise exception using errcode='22023',message='spogomi_team_selection_question_ids_must_be_unique'; end if;
  for v_question in select value from jsonb_array_elements(p_questions) loop
    if jsonb_typeof(v_question) <> 'object' or length(btrim(coalesce(v_question->>'id',''))) not between 1 and 80 or length(btrim(coalesce(v_question->>'prompt',''))) not between 1 and 500 or jsonb_typeof(v_question->'required')<>'boolean' or jsonb_typeof(v_question->'critical')<>'boolean' then raise exception using errcode='22023',message='spogomi_team_selection_question_invalid'; end if;
  end loop;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found then raise exception using errcode='P0002',message='spogomi_team_selection_event_missing'; end if;
  insert into public.spogomi_team_selection_config(event_id,enabled,maximum_selected_teams,questions,revision,updated_by_clerk_id)
  values(p_event_id,p_enabled,p_maximum_selected_teams,p_questions,1,p_actor_clerk_id)
  on conflict(event_id) do update set enabled=excluded.enabled,maximum_selected_teams=excluded.maximum_selected_teams,questions=excluded.questions,revision=public.spogomi_team_selection_config.revision+1,updated_by_clerk_id=excluded.updated_by_clerk_id,updated_at=now()
  where public.spogomi_team_selection_config.revision=p_expected_revision
  returning revision into v_revision;
  if v_revision is null then raise exception using errcode='40001',message='spogomi_team_selection_config_stale'; end if;
  return jsonb_build_object('revision',v_revision,'enabled',p_enabled,'maximumSelectedTeams',p_maximum_selected_teams,'questions',p_questions);
end; $$;

create or replace function public.spogomi_submit_team_application(
  p_event_id uuid,p_division_id uuid,p_actor_clerk_id text,p_team_name text,p_members jsonb,p_answers jsonb,
  p_challenge_photo_storage_path text,p_challenge_comment text,p_members_consent boolean
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_config public.spogomi_team_selection_config%rowtype; v_id uuid; v_member jsonb; v_question jsonb; v_answer jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' or nullif(btrim(p_actor_clerk_id),'') is null then raise exception using errcode='42501',message='spogomi_team_application_submit_forbidden'; end if;
  if length(btrim(coalesce(p_team_name,''))) not between 1 and 80 or jsonb_typeof(p_members)<>'array' or jsonb_array_length(p_members)<>3 or jsonb_typeof(p_answers)<>'object' or length(btrim(coalesce(p_challenge_comment,''))) not between 1 and 500 or p_challenge_photo_storage_path not like p_event_id::text||'/%' or p_members_consent is distinct from true then raise exception using errcode='22023',message='spogomi_team_application_invalid'; end if;
  perform 1 from public.spogomi_events where id=p_event_id and state in ('draft','registration_open') for update;
  if not found then raise exception using errcode='23514',message='spogomi_team_application_closed'; end if;
  select * into v_config from public.spogomi_team_selection_config where event_id=p_event_id and enabled for update;
  if not found then raise exception using errcode='42501',message='spogomi_team_selection_disabled'; end if;
  if not exists(select 1 from public.spogomi_divisions where id=p_division_id and event_id=p_event_id and division_type='world_cup') then raise exception using errcode='22023',message='spogomi_team_application_world_cup_required'; end if;
  if not exists(select 1 from storage.objects where bucket_id='spogomi-team-applications' and name=p_challenge_photo_storage_path) then raise exception using errcode='23514',message='spogomi_team_application_photo_missing'; end if;
  for v_member in select value from jsonb_array_elements(p_members) loop
    if nullif(btrim(v_member->>'memberId'),'') is null or nullif(btrim(v_member->>'name'),'') is null or length(v_member->>'name')>160 then raise exception using errcode='22023',message='spogomi_team_application_members_invalid'; end if;
  end loop;
  if (select count(distinct value->>'memberId') from jsonb_array_elements(p_members))<>3 or (select count(distinct lower(btrim(value->>'name'))) from jsonb_array_elements(p_members))<>3 then raise exception using errcode='22023',message='spogomi_team_application_members_not_distinct'; end if;
  for v_question in select value from jsonb_array_elements(v_config.questions) loop
    v_answer := p_answers->(v_question->>'id');
    if v_answer is not null and jsonb_typeof(v_answer) not in ('string','null') then raise exception using errcode='22023',message='spogomi_team_application_answer_must_be_text'; end if;
    if coalesce((v_question->>'required')::boolean,false) and (v_answer is null or jsonb_typeof(v_answer)='null' or length(btrim(v_answer #>> '{}'))=0) then raise exception using errcode='22023',message='spogomi_team_application_required_answer_missing'; end if;
    if v_answer is not null and jsonb_typeof(v_answer)<>'null' and length(v_answer #>> '{}')>4000 then raise exception using errcode='22023',message='spogomi_team_application_answer_too_long'; end if;
  end loop;
  insert into public.spogomi_team_applications(event_id,division_id,team_name,referrer_clerk_id,members,answers,challenge_version,challenge_duration_minutes,challenge_photo_storage_path,challenge_comment,members_consent_at,members_consent_version)
  values(p_event_id,p_division_id,btrim(p_team_name),btrim(p_actor_clerk_id),p_members,p_answers,'spogomi-team-challenge-v1',30,p_challenge_photo_storage_path,btrim(p_challenge_comment),now(),'spogomi-team-application-consent-v1') returning id into v_id;
  insert into public.spogomi_team_application_events(application_id,event_type,actor_clerk_id,details) values(v_id,'submitted',btrim(p_actor_clerk_id),jsonb_build_object('divisionId',p_division_id));
  return jsonb_build_object('applicationId',v_id,'status','submitted');
end; $$;

create or replace function public.spogomi_decide_team_application(
  p_event_id uuid,p_application_id uuid,p_actor_clerk_id text,p_decision text,p_reason text,p_expected_revision bigint,p_team_challenge_decision text,p_team_challenge_reason text
) returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_app public.spogomi_team_applications%rowtype; v_config public.spogomi_team_selection_config%rowtype; v_selected integer; v_revision bigint;
begin
  if coalesce(auth.role(),'') <> 'service_role' or p_decision is null or p_decision not in ('selected','waitlisted','rejected') or nullif(btrim(p_reason),'') is null or length(p_reason)>1000 or p_expected_revision is null or p_team_challenge_decision is null or p_team_challenge_decision not in ('pending','approved','rejected') or (p_team_challenge_decision='pending' and p_team_challenge_reason is not null) or (p_team_challenge_decision<>'pending' and (nullif(btrim(p_team_challenge_reason),'') is null or length(p_team_challenge_reason)>1000)) or (p_decision='selected' and p_team_challenge_decision<>'approved') then raise exception using errcode='22023',message='spogomi_team_application_decision_invalid'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found or not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_application_organizer_required'; end if;
  select * into v_app from public.spogomi_team_applications where id=p_application_id and event_id=p_event_id for update;
  if not found or v_app.status in ('withdrawn','converted') then raise exception using errcode='P0002',message='spogomi_team_application_unavailable'; end if;
  if v_app.decision_revision<>p_expected_revision then raise exception using errcode='40001',message='spogomi_team_application_decision_stale'; end if;
  select * into v_config from public.spogomi_team_selection_config where event_id=p_event_id and enabled for update;
  if not found then raise exception using errcode='42501',message='spogomi_team_selection_disabled'; end if;
  if p_decision='selected' and v_app.status<>'selected' and v_config.maximum_selected_teams is not null then
    select count(*) into v_selected from public.spogomi_team_applications where event_id=p_event_id and status in ('selected','converted');
    if v_selected>=v_config.maximum_selected_teams then raise exception using errcode='23514',message='spogomi_team_selection_capacity_reached'; end if;
  end if;
  v_revision:=v_app.decision_revision+1;
  update public.spogomi_team_applications set status=p_decision,decision_revision=v_revision,updated_at=now() where id=p_application_id;
  insert into public.spogomi_team_application_decisions(application_id,event_id,division_id,decision_revision,decision,team_challenge_decision,team_challenge_reason,reason,actor_clerk_id) values(p_application_id,p_event_id,v_app.division_id,v_revision,p_decision,p_team_challenge_decision,nullif(btrim(p_team_challenge_reason),''),btrim(p_reason),btrim(p_actor_clerk_id));
  insert into public.spogomi_team_application_events(application_id,event_type,actor_clerk_id,details) values(p_application_id,'decision',btrim(p_actor_clerk_id),jsonb_build_object('decision',p_decision,'teamChallengeDecision',p_team_challenge_decision,'teamChallengeReason',p_team_challenge_reason,'revision',v_revision,'reason',btrim(p_reason)));
  return jsonb_build_object('applicationId',p_application_id,'status',p_decision,'revision',v_revision,'actorClerkId',p_actor_clerk_id,'decidedAt',now());
end; $$;

create or replace function public.spogomi_convert_team_application(p_event_id uuid,p_application_id uuid,p_actor_clerk_id text,p_expected_composition_revision bigint)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_app public.spogomi_team_applications%rowtype; v_config public.spogomi_team_selection_config%rowtype; v_team_id uuid; v_participant_id uuid; v_revision bigint; v_member jsonb; v_result jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' or not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_application_conversion_forbidden'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  select * into v_app from public.spogomi_team_applications where id=p_application_id and event_id=p_event_id for update;
  if not found or v_app.status not in ('selected','converted') then raise exception using errcode='23514',message='spogomi_team_application_not_selected'; end if;
  if v_app.selected_team_id is not null then return jsonb_build_object('teamId',v_app.selected_team_id,'alreadyConverted',true); end if;
  select * into v_config from public.spogomi_team_selection_config where event_id=p_event_id and enabled;
  if not found then raise exception using errcode='42501',message='spogomi_team_selection_disabled'; end if;
  v_result:=public.spogomi_create_team_for_division(p_event_id,v_app.division_id,p_expected_composition_revision,v_app.team_name,p_actor_clerk_id);
  v_team_id:=(v_result->'team'->>'id')::uuid;
  v_revision:=(v_result->>'compositionRevision')::bigint;
  for v_member in select value from jsonb_array_elements(v_app.members) loop
    v_result:=public.spogomi_create_manual_place_for_division(p_event_id,v_app.division_id,v_revision,v_member->>'name',p_actor_clerk_id);
    v_participant_id:=(v_result->'participant'->>'id')::uuid;
    v_revision:=(v_result->>'compositionRevision')::bigint;
    v_result:=public.spogomi_move_participant_to_team_for_division(p_event_id,v_app.division_id,v_participant_id,v_team_id,v_revision,p_actor_clerk_id);
    v_revision:=(v_result->>'compositionRevision')::bigint;
  end loop;
  update public.spogomi_team_applications set status='converted',selected_team_id=v_team_id,updated_at=now() where id=p_application_id;
  insert into public.spogomi_team_application_events(application_id,event_type,actor_clerk_id,details) values(p_application_id,'converted',btrim(p_actor_clerk_id),jsonb_build_object('teamId',v_team_id));
  return jsonb_build_object('teamId',v_team_id,'alreadyConverted',false,'compositionRevision',v_revision);
end; $$;

create or replace function public.spogomi_withdraw_team_application(p_event_id uuid,p_application_id uuid,p_actor_clerk_id text)
returns boolean language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_updated uuid;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception using errcode='42501',message='spogomi_team_application_withdraw_forbidden'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  update public.spogomi_team_applications set status='withdrawn',updated_at=now() where id=p_application_id and event_id=p_event_id and referrer_clerk_id=p_actor_clerk_id and status in ('submitted','waitlisted') returning id into v_updated;
  if v_updated is not null then insert into public.spogomi_team_application_events(application_id,event_type,actor_clerk_id) values(v_updated,'withdrawn',btrim(p_actor_clerk_id)); end if;
  return v_updated is not null;
end; $$;

-- The existing individual admission owner remains canonical; block only the direct World Cup registration branch.
create or replace function public.create_spogomi_admission_request(
  p_event_id uuid,p_team_id uuid,p_requester_clerk_id text,p_request_kind text,p_division_id uuid,p_provided_context text
) returns table(request_id uuid,request_status text,request_kind text,request_team_id uuid,request_division_id uuid)
language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_event public.spogomi_events%rowtype; v_existing public.spogomi_team_join_requests%rowtype; v_division_id uuid:=p_division_id; v_division_count integer; v_policy jsonb; v_capacity_info jsonb; v_quiz_version text;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception using errcode='42501',message='SPOGOMI admission requests require the server role'; end if;
  if p_request_kind not in ('team_join','registration','presence_regularization') or length(btrim(coalesce(p_requester_clerk_id,'')))=0 or length(coalesce(p_provided_context,''))>1200 then raise exception using errcode='22023',message='invalid_spogomi_admission_request'; end if;
  perform pg_advisory_xact_lock(hashtextextended(format('%s:%s:%s',p_event_id,p_requester_clerk_id,p_request_kind),0));
  select * into v_event from public.spogomi_events where id=p_event_id for update;
  if not found or v_event.public_visibility<>'published' or v_event.state='cancelled' then raise exception using errcode='P0002',message='spogomi_admission_request_unavailable'; end if;
  select count(*)::integer into v_division_count from public.spogomi_divisions where event_id=p_event_id;
  if v_division_id is null and v_division_count=1 then select min(id) into v_division_id from public.spogomi_divisions where event_id=p_event_id; end if;
  if v_division_id is null or not exists(select 1 from public.spogomi_divisions where id=v_division_id and event_id=p_event_id) then raise exception using errcode='22023',message='spogomi_admission_division_required'; end if;
  if v_event.mode='mixed' and p_division_id is null then raise exception using errcode='22023',message='spogomi_admission_division_required'; end if;
  if p_team_id is not null and not exists(select 1 from public.spogomi_teams where id=p_team_id and event_id=p_event_id and division_id=v_division_id) then raise exception using errcode='P0002',message='spogomi_admission_request_unavailable'; end if;
  v_policy:=public.spogomi_registration_policy_for_division(p_event_id,v_division_id);
  if p_request_kind='registration' then
    if exists(select 1 from public.spogomi_team_selection_config c join public.spogomi_divisions d on d.event_id=c.event_id where c.event_id=p_event_id and c.enabled and d.id=v_division_id and d.division_type='world_cup') then raise exception using errcode='42501',message='spogomi_world_cup_team_selection_required'; end if;
    if v_event.state<>'registration_open' or coalesce(v_policy->>'directRegistrationOpen','false')<>'true' then raise exception using errcode='42501',message='spogomi_direct_registration_closed'; end if;
    if coalesce(v_policy->>'externalTicketingRequired','false')='true' then raise exception using errcode='42501',message='spogomi_external_ticketing_required'; end if;
    if v_event.mode='world_cup' or exists(select 1 from public.spogomi_divisions where id=v_division_id and division_type='world_cup') then if coalesce(v_policy->>'worldCupDirectRegistrationAllowed','false')<>'true' then raise exception using errcode='42501',message='spogomi_world_cup_official_path_required'; end if; end if;
  elsif p_request_kind='presence_regularization' and v_event.state not in ('in_progress','judging') then raise exception using errcode='42501',message='spogomi_presence_regularization_closed';
  elsif p_request_kind='team_join' and p_team_id is null then raise exception using errcode='22023',message='spogomi_team_join_team_required'; end if;
  select * into v_existing from public.spogomi_team_join_requests request where request.event_id=p_event_id and request.requester_clerk_id=btrim(p_requester_clerk_id) and request.request_kind=p_request_kind and request.status in ('pending','approved') order by request.created_at desc limit 1 for update;
  if found then if v_existing.division_id is distinct from v_division_id or v_existing.team_id is distinct from p_team_id then raise exception using errcode='23505',message='spogomi_admission_request_scope_conflict'; end if; return query select v_existing.id,v_existing.status,v_existing.request_kind,v_existing.team_id,v_existing.division_id; return; end if;
  if exists(select 1 from public.spogomi_participants participant where participant.event_id=p_event_id and participant.clerk_id=btrim(p_requester_clerk_id) and participant.account_link_status='verified' and participant.registration_status='registered') then raise exception using errcode='23505',message='spogomi_account_already_linked_for_event'; end if;
  if p_request_kind='registration' then
    v_capacity_info:=public.spogomi_registration_capacity_for_division(p_event_id,v_division_id);
    if (v_capacity_info->>'capacity') is not null and (v_capacity_info->>'registeredCount')::integer >= (v_capacity_info->>'capacity')::integer then raise exception using errcode='42501',message='spogomi_registration_capacity_reached'; end if;
    if coalesce((public.spogomi_registration_readiness(p_event_id)->>'ready')::boolean,false)=false then raise exception using errcode='42501',message='spogomi_registration_readiness_incomplete'; end if;
    v_quiz_version:=public.spogomi_registration_quiz_definition(p_event_id,v_division_id)->>'quizVersion';
    if not exists(select 1 from public.spogomi_registration_quiz_proofs proof where proof.event_id=p_event_id and proof.division_id=v_division_id and proof.clerk_id=btrim(p_requester_clerk_id) and proof.quiz_version=v_quiz_version and proof.registration_contract_revision=v_event.registration_contract_revision) then raise exception using errcode='42501',message='spogomi_registration_quiz_required'; end if;
  end if;
  insert into public.spogomi_team_join_requests(event_id,team_id,requester_clerk_id,request_kind,division_id,provided_context) values(p_event_id,p_team_id,btrim(p_requester_clerk_id),p_request_kind,v_division_id,btrim(coalesce(p_provided_context,''))) returning * into v_existing;
  insert into public.spogomi_team_join_request_events(request_id,event_id,status,actor_kind,actor_clerk_id,details) values(v_existing.id,p_event_id,'pending','requester',btrim(p_requester_clerk_id),jsonb_build_object('request_kind',p_request_kind,'division_id',v_division_id,'registration_contract_revision',v_event.registration_contract_revision,'quiz_version',v_quiz_version));
  return query select v_existing.id,'pending'::text,p_request_kind,p_team_id,v_division_id;
end; $$;

revoke all on function public.spogomi_update_team_selection_config(uuid,text,bigint,boolean,integer,jsonb),public.spogomi_submit_team_application(uuid,uuid,text,text,jsonb,jsonb,text,text,boolean),public.spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text),public.spogomi_convert_team_application(uuid,uuid,text,bigint),public.spogomi_withdraw_team_application(uuid,uuid,text),public.create_spogomi_admission_request(uuid,uuid,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.spogomi_update_team_selection_config(uuid,text,bigint,boolean,integer,jsonb),public.spogomi_submit_team_application(uuid,uuid,text,text,jsonb,jsonb,text,text,boolean),public.spogomi_decide_team_application(uuid,uuid,text,text,text,bigint,text,text),public.spogomi_convert_team_application(uuid,uuid,text,bigint),public.spogomi_withdraw_team_application(uuid,uuid,text),public.create_spogomi_admission_request(uuid,uuid,text,text,uuid,text) to service_role;
