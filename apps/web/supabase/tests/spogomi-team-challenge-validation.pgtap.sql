begin;
-- Stable quiz and referee fixtures isolate the division projection from their owners.
create or replace function public.spogomi_registration_quiz_definition(p_event_id uuid,p_division_id uuid)
returns jsonb language sql stable set search_path=pg_catalog,public as $$
  select jsonb_build_object('available',true,'quizVersion','projection-test-v1')
$$;
create or replace function public.spogomi_team_referee_status(p_event_id uuid,p_division_id uuid,p_team_id uuid)
returns text language sql stable set search_path=pg_catalog,public as $$ select 'assigned'::text $$;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
select plan(13);

create temporary table validation_fixture_ids(event_id uuid,application_id uuid,application_team_id uuid) on commit drop;

do $$
declare
  v_action uuid:=gen_random_uuid();
  v_event uuid:=gen_random_uuid();
  v_division uuid:=md5(v_event::text||':world_cup')::uuid;
  v_ready uuid:=md5(v_event::text||':team-ready')::uuid;
  v_short uuid:=md5(v_event::text||':team-short')::uuid;
  v_pending uuid:=md5(v_event::text||':team-pending')::uuid;
  v_application_team uuid:=md5(v_event::text||':team-application')::uuid;
  v_no_proof uuid:=md5(v_event::text||':team-no-proof')::uuid;
  v_application uuid:=gen_random_uuid();
  v_application_decision uuid:=gen_random_uuid();
  v_submission uuid;
  v_path text;
  v_snapshot jsonb;
  v_team uuid;
begin
  insert into public.actions(id,created_by_clerk_id,action_date,location_label,waste_kg,cigarette_butts,volunteers_count)
  values(v_action,'team-validation-fixture',current_date,'SQL fixture',0,0,1);
  insert into public.spogomi_events(id,action_id,created_by_clerk_id,name,location_label,mode,state,starts_at,regulation_version,regulation_status,public_visibility,registration_contract_revision,regulation_config)
  values(v_event,v_action,'team-validation-fixture','Validation projection fixture','SQL fixture','world_cup','registration_open',now()+interval '1 day','event-v1','complete','published',1,jsonb_build_object('registrationPolicy',jsonb_build_object('directRegistrationOpen',true)));
  insert into validation_fixture_ids values(v_event,v_application,v_application_team);
  insert into public.spogomi_divisions(id,event_id,division_type,division_key,regulation_version,regulation_status,regulation_config,team_size_config)
  values(v_division,v_event,'world_cup','world_cup','division-v1','complete','{}'::jsonb,'{}'::jsonb);
  insert into public.spogomi_teams(id,event_id,division_id,team_number,public_name)
  values(v_ready,v_event,v_division,1,'Valid team'),(v_short,v_event,v_division,2,'Incomplete team'),(v_pending,v_event,v_division,3,'Pending team'),(v_application_team,v_event,v_division,4,'Application challenge team'),(v_no_proof,v_event,v_division,5,'No proof team');

  insert into public.spogomi_participants(event_id,division_id,team_id,source_system,display_name,registration_status,account_link_status,identity_status,clerk_id)
  select v_event,v_division,team_id,'manual_roster',display_name,'registered','verified','identified',clerk_id
  from (
    select team_id,ordinality,'Member '||ordinality as display_name,'projection-user-'||team_id::text||'-'||ordinality::text as clerk_id
    from (select v_ready as team_id,generate_series(1,3) as ordinality union all select v_short,generate_series(1,2) union all select v_pending,generate_series(1,3) union all select v_application_team,generate_series(1,3) union all select v_no_proof,generate_series(1,3)) members
  ) members;

  insert into public.spogomi_registration_quiz_proofs(event_id,division_id,clerk_id,quiz_version,score,critical_correct,critical_total,other_correct,other_total)
  select v_event,v_division,participant.clerk_id,'projection-test-v1',100,1,1,1,1
  from public.spogomi_participants participant where participant.team_id in (v_ready,v_pending,v_application_team);

  foreach v_team in array array[v_ready,v_pending] loop
    v_snapshot:=public.spogomi_current_world_cup_team_evidence(v_event,v_division,v_team);
    v_path:=v_event::text||'/'||v_division::text||'/'||v_team::text||'/fixture.jpg';
    insert into storage.objects(bucket_id,name,metadata) values('spogomi-team-challenge-proofs',v_path,'{}'::jsonb);
    insert into public.spogomi_team_challenge_submissions(event_id,division_id,team_id,submitted_by_clerk_id,challenge_version,submission_revision,duration_minutes,photo_storage_path,comment,composition_revision,registration_contract_revision,regulation_version,quiz_version,competitor_clerk_ids,quiz_proof_ids)
    values(v_event,v_division,v_team,'fixture-user','spogomi-team-challenge-v1',1,30,v_path,'SQL fixture',0,1,'division-v1','projection-test-v1',array(select proof.value from jsonb_array_elements_text(v_snapshot->'competitorClerkIds') with ordinality as proof(value,ordinality) order by proof.ordinality),array(select proof.value::uuid from jsonb_array_elements_text(v_snapshot->'quizProofIds') with ordinality as proof(value,ordinality) order by proof.ordinality))
    returning id into v_submission;
    if v_team=v_ready then
      insert into public.spogomi_team_challenge_decisions(event_id,division_id,team_id,submission_id,decision_revision,decision,reason,actor_clerk_id)
      values(v_event,v_division,v_team,v_submission,1,'approved','Approved fixture','fixture-organizer');
    end if;
  end loop;

  v_path:=v_event::text||'/application-fixture/challenge.jpg';
  insert into storage.objects(bucket_id,name,metadata) values('spogomi-team-applications',v_path,'{}'::jsonb);
  insert into public.spogomi_team_selection_config(event_id,enabled,maximum_selected_teams,questions)
  values(v_event,true,35,'[]'::jsonb);
  insert into public.spogomi_team_applications(id,event_id,division_id,team_name,referrer_clerk_id,members,answers,challenge_version,challenge_duration_minutes,challenge_photo_storage_path,challenge_comment,members_consent_at,members_consent_version,status,selected_team_id,questionnaire_version,questionnaire_snapshot)
  values(v_application,v_event,v_division,'Application challenge team','application-referrer',
    '[{"memberId":"member-a","name":"Member 1"},{"memberId":"member-b","name":"Member 2"},{"memberId":"member-c","name":"Member 3"}]'::jsonb,
    '{}'::jsonb,'spogomi-team-challenge-v1',30,v_path,'Already reviewed challenge',now(),'consent-test-v1','selected',null,'questions-test-v1','[]'::jsonb);
  insert into public.spogomi_team_application_decisions(id,application_id,event_id,division_id,decision_revision,decision,team_challenge_decision,team_challenge_reason,reason,actor_clerk_id)
  values(v_application_decision,v_application,v_event,v_division,1,'selected','approved','Photo checked','Selected by organizer','fixture-organizer');
  update public.spogomi_team_applications set status='converted',selected_team_id=v_application_team where id=v_application;

  create temporary table validation_projection on commit drop as
  select team_id,validation from jsonb_to_recordset(public.spogomi_world_cup_division_team_validations(v_event,v_division)) as result(team_id uuid,validation jsonb);
end $$;

select is((select count(*)::integer from validation_projection),5,'one incomplete team does not make the division projection unavailable');
select is((select validation->>'status' from validation_projection where team_id=md5((select id::text from public.spogomi_events where name='Validation projection fixture')||':team-ready')::uuid),'ready','approved complete team remains individually valid');
select is((select (validation->>'valid')::boolean from validation_projection where team_id=md5((select id::text from public.spogomi_events where name='Validation projection fixture')||':team-ready')::uuid),true,'current identities, quizzes, challenge and referee combine for the ready team');
select is((select validation->>'status' from validation_projection where validation->>'activeCompetitorCount'='2'),'incomplete','incomplete team receives its own explicit state');
select is((select (validation->>'quizProofCount')::integer from validation_projection where validation->>'activeCompetitorCount'='2'),0,'empty quiz proof arrays are handled as zero rather than SQL null');
select is((select validation->>'status' from validation_projection where validation->>'teamChallengeDecision'='pending'),'challenge_pending','pending team remains independently reviewable');
select ok((select (validation->>'verifiedIdentityCount')::integer=3 from validation_projection where validation->>'status'='ready'),'ready team contains three verified identities');
select is((select count(*)::integer from public.spogomi_team_challenge_submissions where source_application_id is not null),1,'conversion reuses the already approved application challenge as one team submission');
select is((select photo_bucket_id from public.spogomi_team_challenge_submissions where source_application_id=(select application_id from validation_fixture_ids)), 'spogomi-team-applications','the reused challenge keeps its original private photo object');
select is((select count(*)::integer from public.spogomi_team_challenge_decisions where team_id=(select application_team_id from validation_fixture_ids)),0,'application approval is linked without duplicating a second human decision');
select is((select validation->>'teamChallengeSource' from validation_projection where team_id=(select application_team_id from validation_fixture_ids)),'collective_application','team validation reports the reused application proof source');
select is((select validation->>'status' from validation_projection where validation->>'quizProofCount'='0' and validation->>'activeCompetitorCount'='3' and validation->>'teamChallengeSource'='none'),'quiz_missing','complete team without current quiz evidence has an explicit local state');
select is((select (validation->>'valid')::boolean from validation_projection where validation->>'quizProofCount'='0' and validation->>'activeCompetitorCount'='3' and validation->>'teamChallengeSource'='none'),false,'missing current proofs never make an individual team valid');

select * from finish();
rollback;
