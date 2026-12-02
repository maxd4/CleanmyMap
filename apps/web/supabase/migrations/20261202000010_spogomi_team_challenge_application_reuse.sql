-- PURPOSE: reuse the already-reviewed collective application challenge and make World Cup readiness per-team.
-- FORWARD_ONLY: supersedes the validation/projection behavior from 20261202000002 and 20261202000004.
-- SECURITY: challenge evidence stays private; participant, quiz, and referee checks remain independent.

alter table public.spogomi_team_challenge_submissions
  add column photo_bucket_id text not null default 'spogomi-team-challenge-proofs',
  add column source_application_id uuid references public.spogomi_team_applications(id) on delete restrict,
  add column source_application_decision_id uuid references public.spogomi_team_application_decisions(id) on delete restrict,
  add column team_composition_signature text;

alter table public.spogomi_team_challenge_submissions
  drop constraint spogomi_team_challenge_submissions_competitor_clerk_ids_check,
  drop constraint spogomi_team_challenge_submissions_quiz_proof_ids_check,
  add constraint spogomi_team_challenge_source_application_pair check ((source_application_id is null) = (source_application_decision_id is null)),
  add constraint spogomi_team_challenge_photo_bucket check (photo_bucket_id in ('spogomi-team-challenge-proofs','spogomi-team-applications')),
  add constraint spogomi_team_challenge_evidence_arrays check (
    (source_application_id is not null and cardinality(competitor_clerk_ids)=0 and cardinality(quiz_proof_ids)=0)
    or (source_application_id is null and cardinality(competitor_clerk_ids)=3 and cardinality(quiz_proof_ids)=3)
  );
create unique index spogomi_team_challenge_application_source_unique
  on public.spogomi_team_challenge_submissions(source_application_id) where source_application_id is not null;

create or replace function public.spogomi_world_cup_team_composition_signature(p_event_id uuid,p_division_id uuid,p_team_id uuid)
returns text language sql security invoker set search_path=pg_catalog,public as $$
  select md5(p_team_id::text || ':' || coalesce(string_agg(participant.id::text,',' order by participant.id),''))
  from public.spogomi_participants participant
  where participant.event_id=p_event_id and participant.division_id=p_division_id and participant.team_id=p_team_id
    and participant.registration_status='registered'
$$;
revoke all on function public.spogomi_world_cup_team_composition_signature(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.spogomi_world_cup_team_composition_signature(uuid,uuid,uuid) to service_role;

-- Recover historical signatures only where the stored Clerk identities still resolve to the original team places.
update public.spogomi_team_challenge_submissions submission
set team_composition_signature = (
  select md5(submission.team_id::text || ':' || coalesce(string_agg(participant.id::text,',' order by participant.id),''))
  from public.spogomi_participants participant
  where participant.event_id=submission.event_id and participant.division_id=submission.division_id
    and participant.team_id=submission.team_id and participant.registration_status='registered'
    and participant.clerk_id=any(submission.competitor_clerk_ids)
)
where submission.team_composition_signature is null and (
  select count(distinct participant.id) from public.spogomi_participants participant
  where participant.event_id=submission.event_id and participant.division_id=submission.division_id
    and participant.team_id=submission.team_id and participant.registration_status='registered'
    and participant.clerk_id=any(submission.competitor_clerk_ids)
)=3;

create or replace function public.spogomi_current_world_cup_team_evidence(p_event_id uuid,p_division_id uuid,p_team_id uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
  v_team public.spogomi_teams%rowtype;
  v_quiz jsonb;
  v_members text[] := array[]::text[];
  v_proofs uuid[] := array[]::uuid[];
  v_active_count integer := 0;
  v_verified_count integer := 0;
  v_status text := 'ready';
  v_signature text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception using errcode='42501',message='spogomi_team_validation_requires_service_role'; end if;
  select * into v_event from public.spogomi_events where id=p_event_id;
  select * into v_division from public.spogomi_divisions where id=p_division_id and event_id=p_event_id;
  select * into v_team from public.spogomi_teams where id=p_team_id and event_id=p_event_id and division_id=p_division_id;
  if v_event.id is null or v_division.id is null or v_team.id is null or v_division.division_type<>'world_cup' or v_division.regulation_status<>'complete' then
    raise exception using errcode='23514',message='spogomi_world_cup_team_validation_unavailable';
  end if;
  select count(*)::integer into v_active_count from public.spogomi_participants participant
  where participant.event_id=p_event_id and participant.division_id=p_division_id and participant.team_id=p_team_id and participant.registration_status='registered';
  select coalesce(array_agg(participant.clerk_id order by participant.clerk_id),array[]::text[]),count(distinct participant.clerk_id)::integer
    into v_members,v_verified_count
  from public.spogomi_participants participant
  where participant.event_id=p_event_id and participant.division_id=p_division_id and participant.team_id=p_team_id
    and participant.registration_status='registered' and participant.account_link_status='verified' and nullif(btrim(participant.clerk_id),'') is not null;
  v_signature:=public.spogomi_world_cup_team_composition_signature(p_event_id,p_division_id,p_team_id);
  if coalesce(v_active_count,0)<>3 then v_status:='incomplete';
  elsif coalesce(cardinality(v_members),0)<>3 or coalesce(v_verified_count,0)<>3 then v_status:='identity_unverified';
  else
    v_quiz:=public.spogomi_registration_quiz_definition(p_event_id,p_division_id);
    if not coalesce((v_quiz->>'available')::boolean,false) then v_status:='quiz_unavailable';
    else
      select coalesce(array_agg(proof.id order by proof.clerk_id),array[]::uuid[]) into v_proofs
      from (
        select distinct on (candidate.clerk_id) candidate.id,candidate.clerk_id
        from public.spogomi_registration_quiz_proofs candidate
        where candidate.event_id=p_event_id and candidate.division_id=p_division_id and candidate.clerk_id=any(v_members)
          and candidate.quiz_version=v_quiz->>'quizVersion' and candidate.registration_contract_revision=v_event.registration_contract_revision
          and candidate.score between 0 and 100
        order by candidate.clerk_id,candidate.passed_at desc,candidate.id desc
      ) proof;
      if coalesce(cardinality(v_proofs),0)<>3 then v_status:='quiz_missing'; end if;
    end if;
  end if;
  return jsonb_build_object(
    'status',v_status,'activeCompetitorCount',coalesce(v_active_count,0),'verifiedIdentityCount',coalesce(v_verified_count,0),
    'quizProofCount',coalesce(cardinality(v_proofs),0),'competitorClerkIds',to_jsonb(coalesce(v_members,array[]::text[])),
    'quizProofIds',to_jsonb(coalesce(v_proofs,array[]::uuid[])),'compositionSignature',v_signature,
    'compositionRevision',v_event.composition_revision,'registrationContractRevision',v_event.registration_contract_revision,
    'regulationVersion',v_division.regulation_version,'quizVersion',coalesce(v_quiz->>'quizVersion','')
  );
end;
$$;

create or replace function public.spogomi_prepare_team_challenge_submission()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_snapshot jsonb;
begin
  if new.source_application_id is not null then return new; end if;
  if exists(select 1 from public.spogomi_team_challenge_submissions existing where existing.team_id=new.team_id and existing.source_application_id is not null) then
    raise exception using errcode='23514',message='spogomi_team_application_challenge_already_approved';
  end if;
  v_snapshot:=public.spogomi_current_world_cup_team_evidence(new.event_id,new.division_id,new.team_id);
  if v_snapshot->>'status'<>'ready' then raise exception using errcode='23514',message='spogomi_team_challenge_current_evidence_incomplete'; end if;
  new.photo_bucket_id:='spogomi-team-challenge-proofs';
  new.team_composition_signature:=v_snapshot->>'compositionSignature';
  return new;
end;
$$;
revoke all on function public.spogomi_prepare_team_challenge_submission() from public,anon,authenticated,service_role;
drop trigger if exists spogomi_team_challenge_submission_snapshot on public.spogomi_team_challenge_submissions;
create trigger spogomi_team_challenge_submission_snapshot before insert on public.spogomi_team_challenge_submissions
for each row execute function public.spogomi_prepare_team_challenge_submission();

create or replace function public.spogomi_import_approved_application_challenge()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  v_decision public.spogomi_team_application_decisions%rowtype;
  v_app public.spogomi_team_applications%rowtype;
  v_event public.spogomi_events%rowtype;
  v_division public.spogomi_divisions%rowtype;
  v_quiz jsonb;
  v_signature text;
  v_revision bigint;
  v_mapping_count integer;
begin
  if new.status<>'converted' or old.status='converted' or new.selected_team_id is null then return new; end if;
  select * into v_app from public.spogomi_team_applications where id=new.id;
  select * into v_decision from public.spogomi_team_application_decisions
    where application_id=new.id and decision='selected' and team_challenge_decision='approved'
    order by decision_revision desc limit 1;
  if not found then raise exception using errcode='23514',message='spogomi_team_application_challenge_approval_missing'; end if;
  select count(*)::integer into v_mapping_count from public.spogomi_team_application_roster_members member
  where member.application_id=new.id and member.team_id=new.selected_team_id and member.participant_id is not null;
  if v_mapping_count<>3 then raise exception using errcode='23514',message='spogomi_team_application_roster_mapping_missing'; end if;
  if exists(select 1 from public.spogomi_team_challenge_submissions submission where submission.team_id=new.selected_team_id) then return new; end if;
  select * into v_event from public.spogomi_events where id=new.event_id;
  select * into v_division from public.spogomi_divisions where id=new.division_id and event_id=new.event_id;
  v_quiz:=public.spogomi_registration_quiz_definition(new.event_id,new.division_id);
  v_signature:=public.spogomi_world_cup_team_composition_signature(new.event_id,new.division_id,new.selected_team_id);
  select coalesce(max(submission_revision),0)+1 into v_revision from public.spogomi_team_challenge_submissions where team_id=new.selected_team_id;
  insert into public.spogomi_team_challenge_submissions(
    event_id,division_id,team_id,submitted_by_clerk_id,challenge_version,submission_revision,duration_minutes,
    photo_storage_path,photo_bucket_id,comment,composition_revision,registration_contract_revision,regulation_version,quiz_version,
    competitor_clerk_ids,quiz_proof_ids,source_application_id,source_application_decision_id,team_composition_signature,submitted_at
  ) values (
    new.event_id,new.division_id,new.selected_team_id,v_app.referrer_clerk_id,v_app.challenge_version,v_revision,v_app.challenge_duration_minutes,
    v_app.challenge_photo_storage_path,'spogomi-team-applications',v_app.challenge_comment,v_event.composition_revision,v_event.registration_contract_revision,
    v_division.regulation_version,coalesce(v_quiz->>'quizVersion',''),array[]::text[],array[]::uuid[],v_app.id,v_decision.id,v_signature,v_app.submitted_at
  );
  return new;
end;
$$;
revoke all on function public.spogomi_import_approved_application_challenge() from public,anon,authenticated,service_role;
drop trigger if exists spogomi_team_application_zzz_challenge_reuse on public.spogomi_team_applications;
create trigger spogomi_team_application_zzz_challenge_reuse after update of status,selected_team_id on public.spogomi_team_applications
for each row execute function public.spogomi_import_approved_application_challenge();

-- Restore already converted applications whose organizer explicitly approved the Team challenge.
do $$
declare v_app record; v_decision_id uuid; v_event public.spogomi_events%rowtype; v_division public.spogomi_divisions%rowtype; v_quiz jsonb; v_signature text; v_revision bigint; v_count integer;
begin
  for v_app in select * from public.spogomi_team_applications where status='converted' and selected_team_id is not null loop
    select id into v_decision_id from public.spogomi_team_application_decisions
    where application_id=v_app.id and decision='selected' and team_challenge_decision='approved'
    order by decision_revision desc limit 1;
    if v_decision_id is null or exists(select 1 from public.spogomi_team_challenge_submissions where source_application_id=v_app.id)
       or exists(select 1 from public.spogomi_team_challenge_submissions where team_id=v_app.selected_team_id) then continue; end if;
    select count(*)::integer into v_count from public.spogomi_team_application_roster_members
    where application_id=v_app.id and team_id=v_app.selected_team_id and participant_id is not null;
    if v_count<>3 then continue; end if;
    select * into v_event from public.spogomi_events where id=v_app.event_id;
    select * into v_division from public.spogomi_divisions where id=v_app.division_id and event_id=v_app.event_id;
    v_quiz:=public.spogomi_registration_quiz_definition(v_app.event_id,v_app.division_id);
    v_signature:=public.spogomi_world_cup_team_composition_signature(v_app.event_id,v_app.division_id,v_app.selected_team_id);
    select coalesce(max(submission_revision),0)+1 into v_revision from public.spogomi_team_challenge_submissions where team_id=v_app.selected_team_id;
    insert into public.spogomi_team_challenge_submissions(event_id,division_id,team_id,submitted_by_clerk_id,challenge_version,submission_revision,duration_minutes,photo_storage_path,photo_bucket_id,comment,composition_revision,registration_contract_revision,regulation_version,quiz_version,competitor_clerk_ids,quiz_proof_ids,source_application_id,source_application_decision_id,team_composition_signature,submitted_at)
    values(v_app.event_id,v_app.division_id,v_app.selected_team_id,v_app.referrer_clerk_id,v_app.challenge_version,v_revision,v_app.challenge_duration_minutes,v_app.challenge_photo_storage_path,'spogomi-team-applications',v_app.challenge_comment,v_event.composition_revision,v_event.registration_contract_revision,v_division.regulation_version,coalesce(v_quiz->>'quizVersion',''),array[]::text[],array[]::uuid[],v_app.id,v_decision_id,v_signature,v_app.submitted_at);
  end loop;
end $$;

create or replace function public.spogomi_decide_team_challenge(p_event_id uuid,p_division_id uuid,p_team_id uuid,p_submission_id uuid,p_actor_clerk_id text,p_decision text,p_reason text,p_expected_decision_revision bigint)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_snapshot jsonb; v_submission public.spogomi_team_challenge_submissions%rowtype; v_revision bigint; v_id uuid;
begin
  if coalesce(auth.role(),'')<>'service_role' or p_expected_decision_revision is null or p_decision is null or p_decision not in ('approved','rejected') or nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then raise exception using errcode='22023',message='spogomi_team_challenge_decision_invalid'; end if;
  perform 1 from public.spogomi_events where id=p_event_id for update;
  if not found then raise exception using errcode='P0002',message='spogomi_event_not_found'; end if;
  if not public.spogomi_actor_is_event_organizer(p_event_id,p_actor_clerk_id) then raise exception using errcode='42501',message='spogomi_team_challenge_organizer_required'; end if;
  select * into v_submission from public.spogomi_team_challenge_submissions where id=p_submission_id and event_id=p_event_id and division_id=p_division_id and team_id=p_team_id for update;
  if not found or v_submission.source_application_id is not null then raise exception using errcode='P0002',message='spogomi_team_challenge_submission_not_found'; end if;
  if exists(select 1 from public.spogomi_team_challenge_submissions newer where newer.team_id=p_team_id and newer.submission_revision>v_submission.submission_revision) then raise exception using errcode='40001',message='spogomi_team_challenge_submission_stale'; end if;
  if p_decision='approved' then
    v_snapshot:=public.spogomi_current_world_cup_team_evidence(p_event_id,p_division_id,p_team_id);
    if v_snapshot->>'status'<>'ready' or v_snapshot->>'compositionSignature' is distinct from v_submission.team_composition_signature
      or (v_snapshot->>'registrationContractRevision')::bigint<>v_submission.registration_contract_revision
      or v_snapshot->>'regulationVersion'<>v_submission.regulation_version or v_snapshot->>'quizVersion'<>v_submission.quiz_version
      or to_jsonb(v_submission.quiz_proof_ids) is distinct from (v_snapshot->'quizProofIds') then
      raise exception using errcode='40001',message='spogomi_team_validation_evidence_stale'; end if;
  end if;
  select coalesce(max(decision_revision),0) into v_revision from public.spogomi_team_challenge_decisions where team_id=p_team_id;
  if v_revision<>p_expected_decision_revision then raise exception using errcode='40001',message='spogomi_team_challenge_decision_stale'; end if;
  if p_decision='approved' and not exists(select 1 from storage.objects where bucket_id=v_submission.photo_bucket_id and name=v_submission.photo_storage_path) then raise exception using errcode='23514',message='spogomi_team_challenge_photo_missing'; end if;
  v_revision:=v_revision+1;
  insert into public.spogomi_team_challenge_decisions(event_id,division_id,team_id,submission_id,decision_revision,decision,reason,actor_clerk_id)
  values(p_event_id,p_division_id,p_team_id,p_submission_id,v_revision,p_decision,btrim(p_reason),btrim(p_actor_clerk_id)) returning id into v_id;
  return jsonb_build_object('decisionId',v_id,'revision',v_revision,'decision',p_decision,'decidedAt',now(),'actorClerkId',btrim(p_actor_clerk_id));
end;
$$;

create or replace function public.spogomi_world_cup_team_validation(p_event_id uuid,p_division_id uuid,p_team_id uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_snapshot jsonb; v_submission public.spogomi_team_challenge_submissions%rowtype; v_decision public.spogomi_team_challenge_decisions%rowtype; v_application_decision public.spogomi_team_application_decisions%rowtype; v_referee_status text; v_challenge_decision text:='not_submitted'; v_photo_ok boolean:=false; v_application_photo_deleted boolean:=false; v_challenge_current boolean:=false;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception using errcode='42501',message='spogomi_team_validation_requires_service_role'; end if;
  v_snapshot:=public.spogomi_current_world_cup_team_evidence(p_event_id,p_division_id,p_team_id);
  select * into v_submission from public.spogomi_team_challenge_submissions where event_id=p_event_id and division_id=p_division_id and team_id=p_team_id order by submission_revision desc limit 1;
  select * into v_decision from public.spogomi_team_challenge_decisions where team_id=p_team_id and submission_id=v_submission.id order by decision_revision desc limit 1;
  v_referee_status:=public.spogomi_team_referee_status(p_event_id,p_division_id,p_team_id);
  if v_submission.id is not null then
    v_photo_ok:=exists(select 1 from storage.objects where bucket_id=v_submission.photo_bucket_id and name=v_submission.photo_storage_path);
    if v_submission.source_application_id is not null then
      select * into v_application_decision from public.spogomi_team_application_decisions
      where id=v_submission.source_application_decision_id and application_id=v_submission.source_application_id
        and decision='selected' and team_challenge_decision='approved';
      select challenge_photo_deleted_at is not null into v_application_photo_deleted from public.spogomi_team_applications where id=v_submission.source_application_id;
      v_photo_ok:=v_photo_ok or coalesce(v_application_photo_deleted,false);
      v_challenge_decision:=case when v_application_decision.id is not null then 'approved' else 'rejected' end;
      v_challenge_current:=v_submission.team_composition_signature is not null and v_submission.team_composition_signature=v_snapshot->>'compositionSignature';
    else
      v_challenge_decision:=case when v_decision.id is null then 'pending' else v_decision.decision end;
      v_challenge_current:=v_submission.team_composition_signature is not null and v_submission.team_composition_signature=v_snapshot->>'compositionSignature'
        and v_submission.registration_contract_revision=(v_snapshot->>'registrationContractRevision')::bigint
        and v_submission.regulation_version=v_snapshot->>'regulationVersion' and v_submission.quiz_version=v_snapshot->>'quizVersion'
        and to_jsonb(v_submission.quiz_proof_ids) is not distinct from (v_snapshot->'quizProofIds');
    end if;
  end if;
  return jsonb_build_object(
    'valid',v_snapshot->>'status'='ready' and v_submission.id is not null and v_challenge_decision='approved' and v_challenge_current and v_photo_ok and v_referee_status='assigned',
    'status',case when v_snapshot->>'status'<>'ready' then v_snapshot->>'status' when v_submission.id is null then 'challenge_missing' when not v_challenge_current then 'challenge_stale' when v_challenge_decision='pending' then 'challenge_pending' when v_challenge_decision<>'approved' then 'challenge_rejected' when v_referee_status<>'assigned' then 'referee_missing' when not v_photo_ok then 'challenge_photo_unavailable' else 'ready' end,
    'activeCompetitorCount',(v_snapshot->>'activeCompetitorCount')::integer,'verifiedIdentityCount',(v_snapshot->>'verifiedIdentityCount')::integer,
    'quizProofCount',(v_snapshot->>'quizProofCount')::integer,'teamChallengeSubmitted',v_submission.id is not null,
    'teamChallengeDecision',v_challenge_decision,'teamChallengeSource',case when v_submission.source_application_id is not null then 'collective_application' when v_submission.id is not null then 'team_submission' else 'none' end,
    'teamRefereeStatus',v_referee_status,'compositionRevision',v_snapshot->>'compositionRevision','compositionSignature',v_snapshot->>'compositionSignature',
    'regulationVersion',v_snapshot->>'regulationVersion','quizVersion',v_snapshot->>'quizVersion'
  );
end;
$$;

create or replace function public.spogomi_world_cup_division_team_validations(p_event_id uuid,p_division_id uuid)
returns jsonb language plpgsql security invoker set search_path=pg_catalog,public as $$
declare v_result jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception using errcode='42501',message='spogomi_team_validation_requires_service_role'; end if;
  if not exists(select 1 from public.spogomi_divisions where id=p_division_id and event_id=p_event_id and division_type='world_cup') then raise exception using errcode='22023',message='spogomi_world_cup_division_required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('teamId',team.id,'validation',public.spogomi_world_cup_team_validation(p_event_id,p_division_id,team.id)) order by team.team_number),'[]'::jsonb)
  into v_result from public.spogomi_teams team where team.event_id=p_event_id and team.division_id=p_division_id;
  return coalesce(v_result,'[]'::jsonb);
end;
$$;

revoke all on function public.spogomi_world_cup_team_composition_signature(uuid,uuid,uuid),public.spogomi_current_world_cup_team_evidence(uuid,uuid,uuid),public.spogomi_decide_team_challenge(uuid,uuid,uuid,uuid,text,text,text,bigint),public.spogomi_world_cup_team_validation(uuid,uuid,uuid),public.spogomi_world_cup_division_team_validations(uuid,uuid) from public,anon,authenticated;
grant execute on function public.spogomi_world_cup_team_composition_signature(uuid,uuid,uuid),public.spogomi_current_world_cup_team_evidence(uuid,uuid,uuid),public.spogomi_decide_team_challenge(uuid,uuid,uuid,uuid,text,text,text,bigint),public.spogomi_world_cup_team_validation(uuid,uuid,uuid),public.spogomi_world_cup_division_team_validations(uuid,uuid) to service_role;
