-- Executes the canonical creation and detach RPCs against real PostgreSQL state.
begin;
select plan(58);
select set_config('request.jwt.claims', '{"role":"service_role","sub":"enterprise-lifecycle-proof"}', true);

insert into public.partner_onboarding_requests(
  id,submitted_by_user_id,organization_name,organization_type,legal_identity,
  contact_name,contact_channel,contact_details,motivation,status,creator_state
) values (
  '00000000-0000-4000-8000-000000000201','clerk-owner-lifecycle',
  'Lifecycle Test Organization','entreprise','lifecycle-legal-ref','Lifecycle Owner',
  'email','lifecycle@example.test','Transaction proof fixture','accepted','accepted'
);
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values('test-enterprise-lifecycle','00000000-0000-4000-8000-000000000201','accepted',now(),'admin-reviewer','{"name":"Lifecycle Test Organization"}');

select lives_ok($test$
  select public.bootstrap_organization(
    'test-enterprise-lifecycle','lifecycle-ref','admin-reviewer',
    '00000000-0000-4000-8000-000000000202'
  )
$test$,'verified mandate bootstraps the organization fixture');

select lives_ok($test$
  select public.mutate_organization_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-owner-lifecycle',null::uuid,'Lifecycle site',false,
    '00000000-0000-4000-8000-000000000203'
  )
$test$,'organization owner creates a valid site for the atomic action');

create function pg_temp.create_lifecycle_action(
  p_actor text,p_request text,p_fingerprint text,p_org uuid,p_site uuid,p_link_request uuid
) returns table(action_id uuid,replayed boolean)
language plpgsql as $$
declare
  v_sqlstate text;
  v_constraint_name text;
  v_error_context text;
  v_routine_name text;
begin
  return query
    select created.action_id,created.replayed
    from public.create_action_with_relations(
    jsonb_build_object(
      'created_by_clerk_id',p_actor,'actor_name','Lifecycle Owner',
      'organizer_type','company','organizer_id','lifecycle-ref',
      'organizer_name','Lifecycle Test Organization','client_request_id',p_request,
      'action_date',current_date+10,'location_label','Lifecycle action '||p_request,
      'waste_kg',0,'cigarette_butts',0,'volunteers_count',1,'duration_minutes',0,
      'status','pending','action_phase','pre_action','access_mode','public',
      '_enterprise_organization_link',jsonb_build_object(
        'organization_id',p_org,'site_id',p_site,'request_id',p_link_request
      )
    ),
    jsonb_build_array(jsonb_build_object(
      'organizer_clerk_id',p_actor,'organizer_label','Lifecycle Owner','is_primary',true
    )),
    '[]'::jsonb,p_actor,p_request,p_fingerprint,true
    ) created;
exception when others then
  get stacked diagnostics
    v_sqlstate = returned_sqlstate,
    v_constraint_name = constraint_name,
    v_error_context = pg_exception_context;
  v_routine_name := (regexp_match(v_error_context, 'PL/pgSQL function (?:public[.])?([a-z0-9_]+)[(]'))[1];
  raise notice 'PROOF_PHASE=enterprise.action_creation SQLSTATE=% PROOF_CONSTRAINT=% PROOF_ERROR_CODE=% PROOF_ROUTINE=%',
    v_sqlstate,
    coalesce(v_constraint_name, 'none'),
    'unclassified_postgres_error',
    coalesce(v_routine_name, 'unknown');
  raise;
end
$$;

select lives_ok($test$
  select * from pg_temp.create_lifecycle_action(
    'clerk-owner-lifecycle','lifecycle-create-1','fingerprint-lifecycle-create-1',
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000204'
  )
$test$,'canonical RPC creates and attaches an enterprise action in one call');
select is((select count(*)::integer from public.actions where created_by_clerk_id='clerk-owner-lifecycle' and client_request_id='lifecycle-create-1'),1,'successful creation persists exactly one action');
select is((select l.site_id from public.action_organizations l join public.actions a on a.id=l.action_id where a.client_request_id='lifecycle-create-1'),'00000000-0000-4000-8000-000000000203'::uuid,'atomic association persists the validated site');
select is((select count(*)::integer from public.action_organizers ao join public.actions a on a.id=ao.action_id where a.client_request_id='lifecycle-create-1'),1,'canonical child relations persist with the action');

select lives_ok($test$
  select * from pg_temp.create_lifecycle_action(
    'clerk-owner-lifecycle','lifecycle-create-1','fingerprint-lifecycle-create-1',
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000204'
  )
$test$,'exact creation retry replays without duplicating the organization link');
select is((select count(*)::integer from public.actions where created_by_clerk_id='clerk-owner-lifecycle' and client_request_id='lifecycle-create-1'),1,'idempotent retry leaves exactly one action');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000204' and operation='link_action'),1,'idempotent retry retains one link audit record');

select throws_ok($test$
  select * from pg_temp.create_lifecycle_action(
    'clerk-intruder','lifecycle-create-rejected','fingerprint-lifecycle-rejected',
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000205'
  )
$test$,'42501','manager required','unaffiliated actor cannot create an organization-linked action');
select is((select count(*)::integer from public.actions where created_by_clerk_id='clerk-intruder' and client_request_id='lifecycle-create-rejected'),0,'failed association rolls back the action and its child relations');
select is((select count(*)::integer from public.action_organizers ao join public.actions a on a.id=ao.action_id where a.created_by_clerk_id='clerk-intruder' and a.client_request_id='lifecycle-create-rejected'),0,'failed atomic creation leaves no organizer rows behind');

insert into public.organization_campaigns(id,organization_id,title,starts_on,ends_on,state)
values('00000000-0000-4000-8000-000000000206',(select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'Lifecycle campaign',current_date,current_date+30,'active');
select lives_ok($test$
  insert into public.organization_campaign_actions(organization_id,campaign_id,action_id)
  select o.id,'00000000-0000-4000-8000-000000000206',a.id
  from public.organizations o join public.actions a on a.client_request_id='lifecycle-create-1'
  where o.partner_entry_id='test-enterprise-lifecycle'
$test$,'campaign relation is persisted before detach');
select lives_ok($test$
  select public.mutate_organization_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-owner-lifecycle',null::uuid,'Lifecycle site B',false,
    '00000000-0000-4000-8000-000000000210'
  )
$test$,'owner creates a second site for reassignment and movement');
insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
select id,'clerk-site-manager-lifecycle','member','active' from public.organizations where partner_entry_id='test-enterprise-lifecycle';
select lives_ok($test$
  select public.assign_organization_membership_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-owner-lifecycle',(select id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),
    'site_manager',(select id from public.organization_sites where name='Lifecycle site B'),
    '00000000-0000-4000-8000-000000000211'
  )
$test$,'owner assigns an active collaborator to a local site responsibility');
select is((select member_role from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),'site_manager','assignment updates the collaborator role');
select is((select site_id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),(select id from public.organization_sites where name='Lifecycle site B'),'assignment updates the local scope');
select lives_ok($test$
  select public.assign_organization_membership_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-owner-lifecycle',(select id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),
    'site_manager',(select id from public.organization_sites where name='Lifecycle site B'),
    '00000000-0000-4000-8000-000000000211'
  )
$test$,'exact assignment retry is idempotent');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000211' and operation='membership_assignment'),1,'assignment replay retains one audit record');
select throws_ok($test$
  select public.assign_organization_membership_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-site-manager-lifecycle',(select id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),
    'site_manager',(select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000212'
  )
$test$,'42501','owner required','local manager cannot reassign its own membership');
select is((select site_id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),(select id from public.organization_sites where name='Lifecycle site B'),'denied assignment leaves local scope unchanged');
select lives_ok($test$
  select public.move_organization_action_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-1'),
    (select id from public.organization_sites where name='Lifecycle site B'),
    '00000000-0000-4000-8000-000000000213'
  )
$test$,'owner moves the existing action relation to another active site');
select is((select site_id from public.action_organizations where action_id=(select id from public.actions where client_request_id='lifecycle-create-1')),(select id from public.organization_sites where name='Lifecycle site B'),'move updates only the establishment scope');
select is((select count(*)::integer from public.organization_campaign_actions where campaign_id='00000000-0000-4000-8000-000000000206'),1,'move preserves existing campaign membership');
select lives_ok($test$
  select public.move_organization_action_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-1'),
    (select id from public.organization_sites where name='Lifecycle site B'),
    '00000000-0000-4000-8000-000000000213'
  )
$test$,'exact move retry is idempotent');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000213' and operation='move_action'),1,'move replay retains one audit record');
select lives_ok($test$
  update public.actions set status='approved',action_phase='post_action_complete',published_at=now(),review_state='approved',access_mode='public'
  where client_request_id='lifecycle-create-1'
$test$,'fixture moves to a completed and published state for campaign progression proof');
select lives_ok($test$
  select public.mutate_organization_campaign(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',null::uuid,
    'Lifecycle second campaign',current_date,current_date+30,2,'draft','00000000-0000-4000-8000-000000000216'
  )
$test$,'owner creates a second campaign for duplicate-free consolidation');
select lives_ok($test$
  select public.link_organization_campaign_action(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',
    '00000000-0000-4000-8000-000000000216',(select id from public.actions where client_request_id='lifecycle-create-1'),false,
    '00000000-0000-4000-8000-000000000217'
  )
$test$,'same canonical collection can be linked to another campaign');
select is((select (campaign->>'completed_actions')::integer from jsonb_array_elements(public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',0)->'campaigns') campaign where campaign->>'id'='00000000-0000-4000-8000-000000000206'),1,'first campaign counts its eligible completed attached collection');
select is((select (campaign->>'completed_actions')::integer from jsonb_array_elements(public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',0)->'campaigns') campaign where campaign->>'id'='00000000-0000-4000-8000-000000000216'),1,'second campaign independently counts its eligible completed attached collection');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',null,null,current_date,current_date+30,10)),1,'organization consolidation counts a collection linked to multiple campaigns once');
select is((select count(*)::integer from jsonb_array_elements(public.read_organization_campaign_calendar((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle')) campaign where campaign->>'campaign_id'='00000000-0000-4000-8000-000000000206' and jsonb_array_length(campaign->'actions')=1),'1'::integer,'active campaign calendar projects its attached canonical collection');
select lives_ok($test$
  select * from pg_temp.create_lifecycle_action(
    'clerk-owner-lifecycle','lifecycle-site-a','fingerprint-lifecycle-site-a',
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000218'
  )
$test$,'owner creates a second scoped action at another establishment');
select is((select count(*)::integer from jsonb_array_elements(public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-site-manager-lifecycle',0)->'actions')),1,'site manager sees only actions from the assigned establishment');
select ok(exists(select 1 from jsonb_array_elements(public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-site-manager-lifecycle',0)->'actions') action where action->>'id'=(select id::text from public.actions where client_request_id='lifecycle-create-1')),'site manager projection includes its assigned establishment action');
select ok(not exists(select 1 from jsonb_array_elements(public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-site-manager-lifecycle',0)->'actions') action where action->>'id'=(select id::text from public.actions where client_request_id='lifecycle-site-a')),'site manager projection excludes another establishment action');
select throws_ok($test$
  select * from public.organization_report_action_ids(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-site-manager-lifecycle',
    (select id from public.organization_sites where name='Lifecycle site'),null,current_date,current_date+30,10
  )
$test$,'42501','scope unavailable','site manager cannot request another establishment report');
select throws_ok($test$
  select public.move_organization_action_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-member-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-1'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000214'
  )
$test$,'42501','manager required','ordinary member cannot move a collection');
select is((select site_id from public.action_organizations where action_id=(select id from public.actions where client_request_id='lifecycle-create-1')),(select id from public.organization_sites where name='Lifecycle site B'),'denied move leaves establishment unchanged');
select throws_ok($test$
  select public.move_organization_action_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-1'),
    '00000000-0000-4000-8000-000000000299','00000000-0000-4000-8000-000000000215'
  )
$test$,'42501','site unavailable','move rejects a site outside the active organization scope');
select throws_ok($test$
  select public.assign_organization_membership_site(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle',
    (select id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),
    'site_manager',(select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000203'
  )
$test$,'22023','request conflict','reusing a different operation request is rejected');
select is((select site_id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),(select id from public.organization_sites where name='Lifecycle site B'),'request conflict rolls back assignment changes');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000203' and operation='site'),1,'request conflict preserves the original site audit');
select lives_ok($test$
  select public.unlink_organization_action(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-owner-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-1'),
    (select id from public.organization_sites where name='Lifecycle site B'),
    '00000000-0000-4000-8000-000000000207'
  )
$test$,'authorized action creator detaches through the audited transaction');
select ok(exists(select 1 from public.actions where client_request_id='lifecycle-create-1'),'detach preserves the canonical Action');
select is((select count(*)::integer from public.action_organizations where action_id=(select id from public.actions where client_request_id='lifecycle-create-1')),0,'detach removes the organization/site association');
select is((select count(*)::integer from public.organization_campaign_actions where campaign_id='00000000-0000-4000-8000-000000000206'),0,'foreign-key cascade removes campaign relations on detach');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000207' and operation='unlink_action'),1,'successful detach is audited in the same transaction');
select lives_ok($test$
  select public.unlink_organization_action(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-owner-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-1'),
    (select id from public.organization_sites where name='Lifecycle site B'),
    '00000000-0000-4000-8000-000000000207'
  )
$test$,'exact detach retry replays successfully');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000207' and operation='unlink_action'),1,'detach replay does not duplicate the audit record');

insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
select id,'clerk-member-lifecycle','member','active' from public.organizations where partner_entry_id='test-enterprise-lifecycle';
select lives_ok($test$
  select * from pg_temp.create_lifecycle_action(
    'clerk-owner-lifecycle','lifecycle-create-2','fingerprint-lifecycle-create-2',
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000208'
  )
$test$,'owner creates a second linked Action for the unauthorized detach fixture');
select throws_ok($test$
  select public.unlink_organization_action(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),
    'clerk-member-lifecycle',
    (select id from public.actions where client_request_id='lifecycle-create-2'),
    (select id from public.organization_sites where name='Lifecycle site'),
    '00000000-0000-4000-8000-000000000209'
  )
$test$,'42501','manager required','ordinary organization member cannot detach a collection');
select is((select count(*)::integer from public.action_organizations where action_id=(select id from public.actions where client_request_id='lifecycle-create-2')),1,'denied detach leaves the organization link unchanged');
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000209'),0,'denied detach writes no audit record');
select lives_ok($test$
  select public.mutate_organization_membership(
    (select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-owner-lifecycle','revoke',
    (select id from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),null,null,null,
    '00000000-0000-4000-8000-000000000219'
  )
$test$,'owner revokes the site manager membership');
select is((select state from public.organization_memberships where clerk_user_id='clerk-site-manager-lifecycle'),'revoked','revocation is persisted for the local manager');
select throws_ok($test$
  select public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-lifecycle'),'clerk-site-manager-lifecycle',0)
$test$,'42501','scope unavailable','revoked site manager cannot read organization workspace');

select * from finish();
rollback;
