-- PURPOSE: persist private Team challenge evidence and explicit versioned organizer decisions.
-- CALLER: authenticated server routes using service_role; organizer actor checked in SQL.
-- AUTHORIZATION_BOUNDARY: RLS service-only; no public projection or client table grants.
-- IDEMPOTENCY: submissions are append-only attempts; decision revisions are monotonic per team.
-- ATOMICITY: event row lock serializes submissions, composition changes and decisions.
-- FAILURE_BEHAVIOR: fail closed on missing/current quiz proof, composition or regulation drift.
-- SEARCH_PATH: fixed; SECURITY INVOKER functions rely on service_role and existing organizer predicate.
-- GRANTS: RPC execute restricted to service_role.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('spogomi-team-challenge-proofs', 'spogomi-team-challenge-proofs', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create table public.spogomi_team_challenge_submissions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.spogomi_events(id) on delete cascade,
  division_id uuid not null,
  team_id uuid not null,
  submitted_by_clerk_id text not null check (length(btrim(submitted_by_clerk_id)) > 0),
  challenge_version text not null check (length(btrim(challenge_version)) > 0),
  submission_revision bigint not null check (submission_revision > 0),
  duration_minutes integer not null check (duration_minutes = 30),
  photo_storage_path text not null check (length(btrim(photo_storage_path)) between 1 and 500),
  comment text not null check (length(btrim(comment)) between 1 and 500),
  composition_revision bigint not null check (composition_revision >= 0),
  registration_contract_revision bigint not null check (registration_contract_revision >= 0),
  regulation_version text not null,
  quiz_version text not null,
  competitor_clerk_ids text[] not null check (cardinality(competitor_clerk_ids) = 3),
  quiz_proof_ids uuid[] not null check (cardinality(quiz_proof_ids) = 3),
  submitted_at timestamptz not null default now(),
  foreign key (team_id, event_id, division_id) references public.spogomi_teams(id, event_id, division_id) on delete cascade,
  foreign key (division_id, event_id) references public.spogomi_divisions(id, event_id) on delete cascade,
  unique (team_id, submission_revision),
  unique (id, event_id, division_id, team_id)
);
create index spogomi_team_challenge_submission_lookup on public.spogomi_team_challenge_submissions(event_id, division_id, team_id, submitted_at desc);

create table public.spogomi_team_challenge_decisions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.spogomi_events(id) on delete cascade,
  division_id uuid not null,
  team_id uuid not null,
  submission_id uuid not null,
  decision_revision bigint not null check (decision_revision > 0),
  decision text not null check (decision in ('approved','rejected')),
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  actor_clerk_id text not null check (length(btrim(actor_clerk_id)) > 0),
  decided_at timestamptz not null default now(),
  foreign key (team_id, event_id, division_id) references public.spogomi_teams(id, event_id, division_id) on delete cascade,
  foreign key (division_id, event_id) references public.spogomi_divisions(id, event_id) on delete cascade,
  foreign key (submission_id, event_id, division_id, team_id) references public.spogomi_team_challenge_submissions(id, event_id, division_id, team_id) on delete restrict,
  unique (team_id, decision_revision)
);
create index spogomi_team_challenge_decision_latest on public.spogomi_team_challenge_decisions(team_id, decision_revision desc);

alter table public.spogomi_team_challenge_submissions enable row level security;
alter table public.spogomi_team_challenge_decisions enable row level security;
revoke all on public.spogomi_team_challenge_submissions, public.spogomi_team_challenge_decisions from public, anon, authenticated, service_role;
grant select, insert on public.spogomi_team_challenge_submissions, public.spogomi_team_challenge_decisions to service_role;
create policy spogomi_team_challenge_submissions_service_only on public.spogomi_team_challenge_submissions for all to service_role using (true) with check (true);
create policy spogomi_team_challenge_decisions_service_only on public.spogomi_team_challenge_decisions for all to service_role using (true) with check (true);

create or replace function public.spogomi_current_world_cup_team_evidence(p_event_id uuid, p_division_id uuid, p_team_id uuid)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
  v_team public.spogomi_teams%rowtype;
  v_quiz jsonb;
  v_members text[];
  v_proofs uuid[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception using errcode='42501', message='spogomi_team_validation_requires_service_role'; end if;
  select * into v_event from public.spogomi_events where id=p_event_id;
  select * into v_division from public.spogomi_divisions where id=p_division_id and event_id=p_event_id;
  select * into v_team from public.spogomi_teams where id=p_team_id and event_id=p_event_id and division_id=p_division_id;
  if v_event.id is null or v_division.id is null or v_team.id is null or v_division.division_type <> 'world_cup' or v_division.regulation_status <> 'complete' then
    raise exception using errcode='23514', message='spogomi_world_cup_team_validation_unavailable';
  end if;
  v_quiz := public.spogomi_registration_quiz_definition(p_event_id,p_division_id);
  if not coalesce((v_quiz->>'available')::boolean,false) then raise exception using errcode='23514', message='spogomi_participant_quiz_unavailable'; end if;
  select array_agg(p.clerk_id order by p.clerk_id) into v_members
  from public.spogomi_participants p
  where p.event_id=p_event_id and p.division_id=p_division_id and p.team_id=p_team_id
    and p.registration_status='registered' and p.clerk_id is not null;
  if cardinality(v_members) <> 3 or (select count(distinct x) from unnest(v_members) x) <> 3 then
    raise exception using errcode='23514', message='spogomi_team_requires_three_distinct_competitors';
  end if;
  select array_agg(proof.id order by proof.clerk_id) into v_proofs
  from (
    select distinct on (candidate.clerk_id) candidate.id, candidate.clerk_id
    from public.spogomi_registration_quiz_proofs candidate
    where candidate.event_id=p_event_id and candidate.division_id=p_division_id
      and candidate.clerk_id=any(v_members) and candidate.quiz_version=v_quiz->>'quizVersion'
      and candidate.registration_contract_revision=v_event.registration_contract_revision
      and candidate.score between 0 and 100
    order by candidate.clerk_id, candidate.passed_at desc, candidate.id desc
  ) proof;
  if cardinality(v_proofs) <> 3 then raise exception using errcode='23514', message='spogomi_three_current_participant_quiz_proofs_required'; end if;
  return jsonb_build_object('compositionRevision',v_event.composition_revision,'regulationVersion',v_division.regulation_version,
    'registrationContractRevision',v_event.registration_contract_revision,'quizVersion',v_quiz->>'quizVersion','competitorClerkIds',to_jsonb(v_members),'quizProofIds',to_jsonb(v_proofs));
end;
$$;

create or replace function public.spogomi_submit_team_challenge(p_event_id uuid,p_division_id uuid,p_team_id uuid,p_actor_clerk_id text,p_challenge_version text,p_duration_minutes integer,p_photo_storage_path text,p_comment text)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_snapshot jsonb; v_event public.spogomi_events%rowtype; v_id uuid; v_submission_revision bigint;
begin
  if coalesce(auth.role(),'') <> 'service_role' or nullif(btrim(p_actor_clerk_id),'') is null then raise exception using errcode='42501',message='spogomi_team_challenge_submit_forbidden'; end if;
  if p_duration_minutes is distinct from 30 or p_challenge_version is distinct from 'spogomi-team-challenge-v1' or length(btrim(coalesce(p_comment,''))) not between 1 and 500 or nullif(btrim(p_photo_storage_path),'') is null or p_photo_storage_path not like p_event_id::text||'/'||p_division_id::text||'/'||p_team_id::text||'/%' then raise exception using errcode='22023',message='spogomi_team_challenge_submission_invalid'; end if;
  select * into v_event from public.spogomi_events where id=p_event_id for update;
  if not found or v_event.state not in ('draft','registration_open') then raise exception using errcode='23514',message='spogomi_team_challenge_closed'; end if;
  if not exists(select 1 from storage.objects where bucket_id='spogomi-team-challenge-proofs' and name=btrim(p_photo_storage_path)) then raise exception using errcode='23514',message='spogomi_team_challenge_photo_missing'; end if;
  if not exists(select 1 from public.spogomi_participants where event_id=p_event_id and division_id=p_division_id and team_id=p_team_id and clerk_id=btrim(p_actor_clerk_id) and registration_status='registered') then raise exception using errcode='42501',message='spogomi_team_challenge_member_required'; end if;
  v_snapshot := public.spogomi_current_world_cup_team_evidence(p_event_id,p_division_id,p_team_id);
  select coalesce(max(submission_revision),0)+1 into v_submission_revision from public.spogomi_team_challenge_submissions where team_id=p_team_id;
  insert into public.spogomi_team_challenge_submissions(event_id,division_id,team_id,submitted_by_clerk_id,challenge_version,submission_revision,duration_minutes,photo_storage_path,comment,composition_revision,registration_contract_revision,regulation_version,quiz_version,competitor_clerk_ids,quiz_proof_ids)
  values(p_event_id,p_division_id,p_team_id,btrim(p_actor_clerk_id),btrim(p_challenge_version),v_submission_revision,p_duration_minutes,btrim(p_photo_storage_path),btrim(p_comment),(v_snapshot->>'compositionRevision')::bigint,(v_snapshot->>'registrationContractRevision')::bigint,v_snapshot->>'regulationVersion',v_snapshot->>'quizVersion',array(select value from jsonb_array_elements_text(v_snapshot->'competitorClerkIds') as members(value)),array(select value::uuid from jsonb_array_elements_text(v_snapshot->'quizProofIds') as proofs(value))) returning id into v_id;
  return jsonb_build_object('submissionId',v_id,'submissionRevision',v_submission_revision,'submittedAt',now(),'status','pending');
end;
$$;

create or replace function public.spogomi_decide_team_challenge(p_event_id uuid,p_division_id uuid,p_team_id uuid,p_submission_id uuid,p_actor_clerk_id text,p_decision text,p_reason text,p_expected_decision_revision bigint)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_snapshot jsonb; v_submission public.spogomi_team_challenge_submissions%rowtype; v_revision bigint; v_id uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' or p_expected_decision_revision is null or p_decision is null or p_decision not in ('approved','rejected') or nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception using errcode='22023',message='spogomi_team_challenge_decision_invalid'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found then raise exception using errcode='P0002',message='spogomi_event_not_found'; end if;
  if not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_challenge_organizer_required'; end if;
  select * into v_submission from public.spogomi_team_challenge_submissions where id=p_submission_id and event_id=p_event_id and division_id=p_division_id and team_id=p_team_id for update;
  if not found then raise exception using errcode='P0002',message='spogomi_team_challenge_submission_not_found'; end if;
  if exists(select 1 from public.spogomi_team_challenge_submissions newer where newer.team_id=p_team_id and newer.submission_revision>v_submission.submission_revision) then raise exception using errcode='40001',message='spogomi_team_challenge_submission_stale'; end if;
  if p_decision='approved' then
    v_snapshot := public.spogomi_current_world_cup_team_evidence(p_event_id,p_division_id,p_team_id);
    if (v_snapshot->>'compositionRevision')::bigint <> v_submission.composition_revision or (v_snapshot->>'registrationContractRevision')::bigint <> v_submission.registration_contract_revision or v_snapshot->>'regulationVersion' <> v_submission.regulation_version or v_snapshot->>'quizVersion' <> v_submission.quiz_version or (v_snapshot->'quizProofIds') <> to_jsonb(v_submission.quiz_proof_ids) then raise exception using errcode='40001',message='spogomi_team_validation_evidence_stale'; end if;
  end if;
  select coalesce(max(decision_revision),0) into v_revision from public.spogomi_team_challenge_decisions where team_id=p_team_id;
  if v_revision <> p_expected_decision_revision then raise exception using errcode='40001',message='spogomi_team_challenge_decision_stale'; end if;
  if p_decision='approved' and not exists(select 1 from storage.objects where bucket_id='spogomi-team-challenge-proofs' and name=v_submission.photo_storage_path) then raise exception using errcode='23514',message='spogomi_team_challenge_photo_missing'; end if;
  v_revision := v_revision + 1;
  insert into public.spogomi_team_challenge_decisions(event_id,division_id,team_id,submission_id,decision_revision,decision,reason,actor_clerk_id) values(p_event_id,p_division_id,p_team_id,p_submission_id,v_revision,p_decision,btrim(p_reason),btrim(p_actor_clerk_id)) returning id into v_id;
  return jsonb_build_object('decisionId',v_id,'revision',v_revision,'decision',p_decision,'decidedAt',now(),'actorClerkId',btrim(p_actor_clerk_id));
end;
$$;

create or replace function public.spogomi_world_cup_team_validation(p_event_id uuid,p_division_id uuid,p_team_id uuid)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_snapshot jsonb; v_submission public.spogomi_team_challenge_submissions%rowtype; v_decision public.spogomi_team_challenge_decisions%rowtype; v_referee_status text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception using errcode='42501',message='spogomi_team_validation_requires_service_role'; end if;
  v_snapshot := public.spogomi_current_world_cup_team_evidence(p_event_id,p_division_id,p_team_id);
  select * into v_submission from public.spogomi_team_challenge_submissions where event_id=p_event_id and division_id=p_division_id and team_id=p_team_id order by submission_revision desc limit 1;
  select * into v_decision from public.spogomi_team_challenge_decisions where team_id=p_team_id order by decision_revision desc limit 1;
  v_referee_status := public.spogomi_team_referee_status(p_event_id,p_division_id,p_team_id);
  return jsonb_build_object('valid',coalesce(v_submission.id is not null and v_decision.decision='approved' and v_decision.submission_id=v_submission.id and v_submission.composition_revision=(v_snapshot->>'compositionRevision')::bigint and v_submission.registration_contract_revision=(v_snapshot->>'registrationContractRevision')::bigint and v_submission.regulation_version=v_snapshot->>'regulationVersion' and v_submission.quiz_version=v_snapshot->>'quizVersion' and v_referee_status='assigned' and exists(select 1 from storage.objects where bucket_id='spogomi-team-challenge-proofs' and name=v_submission.photo_storage_path),false), 'quizProofCount',jsonb_array_length(v_snapshot->'quizProofIds'),'teamChallengeSubmitted',v_submission.id is not null,'teamChallengeDecision',case when v_submission.id is null then 'not_submitted' when v_decision.id is null or v_decision.submission_id<>v_submission.id then 'pending' else v_decision.decision end,'teamRefereeStatus',v_referee_status,'compositionRevision',v_snapshot->>'compositionRevision','regulationVersion',v_snapshot->>'regulationVersion');
end;
$$;

revoke all on function public.spogomi_current_world_cup_team_evidence(uuid,uuid,uuid),public.spogomi_submit_team_challenge(uuid,uuid,uuid,text,text,integer,text,text),public.spogomi_decide_team_challenge(uuid,uuid,uuid,uuid,text,text,text,bigint),public.spogomi_world_cup_team_validation(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.spogomi_current_world_cup_team_evidence(uuid,uuid,uuid),public.spogomi_submit_team_challenge(uuid,uuid,uuid,text,text,integer,text,text),public.spogomi_decide_team_challenge(uuid,uuid,uuid,uuid,text,text,text,bigint),public.spogomi_world_cup_team_validation(uuid,uuid,uuid) to service_role;
