begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
select plan(6);

create temporary table selection_fixture(event_id uuid, division_id uuid, application_35 uuid, application_36 uuid, referrer_35 text) on commit drop;

do $$
declare
  v_action uuid := gen_random_uuid();
  v_event uuid := gen_random_uuid();
  v_division uuid := gen_random_uuid();
  v_35 uuid;
  v_36 uuid;
  v_referrer_35 text := 'selection-capacity-referrer-35';
  v_app uuid;
  v_path text;
  i integer;
begin
  insert into public.actions(id, created_by_clerk_id, action_date, location_label, waste_kg, cigarette_butts, volunteers_count)
  values(v_action, 'selection-capacity-organizer', current_date, 'SQL fixture', 0, 0, 1);
  insert into public.spogomi_events(id, action_id, created_by_clerk_id, name, location_label, mode, state, starts_at, regulation_version, regulation_status, public_visibility, registration_contract_revision, regulation_config)
  values(v_event, v_action, 'selection-capacity-organizer', 'Selection capacity contract', 'SQL fixture', 'world_cup', 'registration_open', now()+interval '1 day', 'fixture-v1', 'complete', 'published', 1,
    jsonb_build_object('registrationPolicy',jsonb_build_object('directRegistrationOpen',true)));
  insert into public.spogomi_divisions(id,event_id,division_type,division_key,regulation_version,regulation_status,regulation_config,team_size_config)
  values(v_division,v_event,'world_cup','world_cup','fixture-v1','complete','{}'::jsonb,'{}'::jsonb);
  perform public.spogomi_update_team_selection_config(v_event,'selection-capacity-organizer',0,true,35,
    '[{"id":"motivation","prompt":"Pourquoi cette équipe ?","required":false,"critical":false}]'::jsonb);

  for i in 1..36 loop
    v_app := gen_random_uuid();
    v_path := v_event::text || '/' || i::text || '/challenge.jpg';
    insert into storage.objects(bucket_id,name,metadata) values('spogomi-team-applications',v_path,'{}'::jsonb);
    insert into public.spogomi_team_applications(id,event_id,division_id,team_name,referrer_clerk_id,members,answers,challenge_version,challenge_duration_minutes,challenge_photo_storage_path,challenge_comment,members_consent_at,members_consent_version,status)
    values(v_app,v_event,v_division,'Capacity team '||i,'selection-capacity-referrer-'||i,
      jsonb_build_array(jsonb_build_object('memberId',i||'-a','name','Member '||i||' A'),jsonb_build_object('memberId',i||'-b','name','Member '||i||' B'),jsonb_build_object('memberId',i||'-c','name','Member '||i||' C')),
      '{}'::jsonb,'spogomi-team-challenge-v1',30,v_path,'SQL contract proof',now(),'fixture-consent-v1','submitted');
    if i <= 34 then
      update public.spogomi_team_applications set status='selected', decision_revision=1 where id=v_app;
      insert into public.spogomi_team_application_decisions(application_id,event_id,division_id,decision_revision,decision,team_challenge_decision,team_challenge_reason,reason,actor_clerk_id)
      values(v_app,v_event,v_division,1,'selected','approved','Reviewed in fixture','Capacity seed','selection-capacity-organizer');
    elsif i=35 then v_35:=v_app;
    else v_36:=v_app;
    end if;
  end loop;
  insert into selection_fixture values(v_event,v_division,v_35,v_36,v_referrer_35);
end $$;

select is((select count(*)::integer from public.spogomi_team_applications where event_id=(select event_id from selection_fixture) and status in ('selected','converted')),34,'fixture begins with 34 selected teams');
select is(public.spogomi_decide_team_application((select event_id from selection_fixture),(select application_35 from selection_fixture),'selection-capacity-organizer','selected','Selected by organizer',0,'approved','Team challenge reviewed')->>'status','selected','35th selection is accepted');
select throws_ok(format('select public.spogomi_decide_team_application(%L,%L,%L,%L,%L,0,%L,%L)',(select event_id from selection_fixture),(select application_36 from selection_fixture),'selection-capacity-organizer','selected','Selected by organizer','approved','Team challenge reviewed'),'23514','spogomi_team_selection_capacity_reached','36th selection is rejected by the transactional capacity guard');
select is((select count(*)::integer from public.spogomi_team_applications where event_id=(select event_id from selection_fixture) and status in ('selected','converted')),35,'rejected 36th decision leaves exactly 35 selected');
select is(public.spogomi_withdraw_team_application((select event_id from selection_fixture),(select application_35 from selection_fixture),(select referrer_35 from selection_fixture)),true,'selected application can withdraw and release its place');
select is((select count(*)::integer from public.spogomi_team_applications where event_id=(select event_id from selection_fixture) and status in ('selected','converted')),34,'withdrawal releases one selection capacity slot');

select * from finish();
rollback;
