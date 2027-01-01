-- Organization isolation and lifecycle behavior executed against the replayed PostgreSQL schema.
begin;
select plan(95);
select has_table('public','organizations','organization table exists');
select has_table('public','organization_memberships','membership table exists');
select has_table('public','action_organizations','action association table exists');
select has_table('public','organization_campaigns','campaign table exists');
select has_table('public','organization_sites','site table exists');
select has_table('public','organization_campaign_actions','campaign action table exists');
select has_table('public','organization_audit','audit table exists');
select ok((select bool_and(relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('organizations','organization_memberships','organization_sites','action_organizations','organization_campaigns','organization_campaign_actions','organization_audit')), 'all seven tables have RLS');
select ok(not has_table_privilege('anon','public.organizations','SELECT'),'anonymous cannot read organizations');
select ok(not has_table_privilege('authenticated','public.organization_memberships','SELECT'),'browser cannot read memberships');
select ok(not has_table_privilege('authenticated','public.action_organizations','SELECT'),'browser cannot read action links');
select ok(not has_table_privilege('authenticated','public.organization_audit','SELECT'),'browser cannot read audit');
select ok(not has_table_privilege('service_role','public.organization_memberships','UPDATE'),'service cannot mutate membership table directly');
select ok(not has_function_privilege('authenticated','public.bootstrap_organization(text,text,text,uuid)','EXECUTE'),'browser cannot bootstrap');
select ok(not has_function_privilege('authenticated','public.mutate_organization_membership(uuid,text,text,uuid,text,text,uuid,uuid)','EXECUTE'),'browser cannot change memberships');
select ok(not has_function_privilege('anon','public.organization_report_action_ids(uuid,text,uuid,uuid,date,date,integer)','EXECUTE'),'anonymous cannot resolve report scope');
select ok(not has_function_privilege('authenticated','public.organization_report_action_ids(uuid,text,uuid,uuid,date,date,integer)','EXECUTE'),'browser cannot resolve report scope');
select ok(has_function_privilege('service_role','public.organization_report_action_ids(uuid,text,uuid,uuid,date,date,integer)','EXECUTE'),'server can resolve scope');
select ok(not has_function_privilege('service_role','public.organization_actor_role(uuid,text)','EXECUTE'),'helper not externally callable');
select ok(not has_function_privilege('service_role','public.organization_lock_enabled(uuid)','EXECUTE'),'lock helper not externally callable');
select ok(not has_function_privilege('anon','public.read_organization_team_members(uuid,text)','EXECUTE'),'anonymous cannot read a team roster');
select ok(not has_function_privilege('authenticated','public.read_organization_team_members(uuid,text)','EXECUTE'),'browser cannot read a team roster directly');
select ok(has_function_privilege('service_role','public.read_organization_team_members(uuid,text)','EXECUTE'),'server can read a team roster');
select ok(not has_function_privilege('anon','public.load_public_action_participant_visibility(uuid)','EXECUTE'),'anonymous cannot invoke the public action participant projection');
select ok(not has_function_privilege('authenticated','public.load_public_action_participant_visibility(uuid)','EXECUTE'),'browser cannot invoke the public action participant projection directly');
select ok(has_function_privilege('service_role','public.load_public_action_participant_visibility(uuid)','EXECUTE'),'server can invoke the public action participant projection');
select ok(not has_function_privilege('authenticated','public.read_organization_member_collections(uuid,text,integer)','EXECUTE'),'browser cannot read member collections directly');
select ok(has_function_privilege('service_role','public.read_organization_member_collections(uuid,text,integer)','EXECUTE'),'server can read the scoped member collection projection');
select ok(not has_function_privilege('anon','public.leave_organization(uuid,text,uuid)','EXECUTE'),'anonymous cannot leave an organization');
select ok(not has_function_privilege('authenticated','public.leave_organization(uuid,text,uuid)','EXECUTE'),'browser cannot call the leave RPC directly');
select ok(has_function_privilege('service_role','public.leave_organization(uuid,text,uuid)','EXECUTE'),'server can perform a session-scoped leave');
select ok(not has_function_privilege('anon','public.list_organization_bootstrap_queue()','EXECUTE'),'anonymous cannot read the mandate review queue');
select ok(not has_function_privilege('authenticated','public.list_organization_bootstrap_queue()','EXECUTE'),'browser cannot read the mandate review queue');
select ok(has_function_privilege('service_role','public.list_organization_bootstrap_queue()','EXECUTE'),'admin API server can read the mandate review queue');
select throws_ok($test$select public.organization_report_action_ids('00000000-0000-4000-8000-000000000001','unknown',null,null,'2026-01-01','2026-12-31',10)$test$,'42501','scope unavailable','unknown scope fails closed');
select throws_ok($test$select public.bootstrap_organization('unknown','unknown','actor','00000000-0000-4000-8000-000000000001')$test$,'42501','verified mandate required','unknown partner cannot bootstrap');
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
values
  ('00000000-0000-4000-8000-000000000101','clerk-owner-a','Entreprise Alpha','entreprise','alpha-ref','Référent Alpha','email','alpha@example.test','Test transactionnel','accepted','accepted'),
  ('00000000-0000-4000-8000-000000000102','clerk-owner-b','Entreprise Beta','entreprise','beta-ref','Référent Beta','email','beta@example.test','Test transactionnel','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values
  ('test-enterprise-alpha','00000000-0000-4000-8000-000000000101','accepted',now(),'admin-reviewer','{"name":"Entreprise Alpha"}'),
  ('test-enterprise-beta','00000000-0000-4000-8000-000000000102','accepted',now(),'admin-reviewer','{"name":"Entreprise Beta"}');
select is((select count(*)::integer from public.list_organization_bootstrap_queue()),2,'review queue exposes only the two accepted, not-yet-activated organization mandates');
select ok(
  public.bootstrap_organization('test-enterprise-alpha','alpha-ref','admin-reviewer','00000000-0000-4000-8000-000000000111') is not null,
  'bootstrap returns the new organization identity');
select ok(
  public.bootstrap_organization('test-enterprise-beta','beta-ref','admin-reviewer','00000000-0000-4000-8000-000000000112') is not null,
  'bootstrap creates a real Beta organization');
select is(
  (select count(*)::integer from public.organizations where partner_entry_id='test-enterprise-alpha'),
  1,
  'bootstrap creates one stable organization identity');
select is((select count(*)::integer from public.organizations where partner_entry_id='test-enterprise-beta'),1,'Beta has a persisted organization identity');
select isnt((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),(select id from public.organizations where partner_entry_id='test-enterprise-beta'),'Alpha and Beta have distinct non-null organization IDs');
select lives_ok($test$select public.mutate_organization_site((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a',null::uuid,'Alpha Centre',false,'00000000-0000-4000-8000-000000000131')$test$,'Alpha owner creates a scoped establishment');
select lives_ok($test$select public.mutate_organization_site((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-b',null::uuid,'Beta Centre',false,'00000000-0000-4000-8000-000000000132')$test$,'Beta owner creates a separate scoped establishment');
select is((select count(*)::integer from public.organization_sites s join public.organizations o on o.id=s.organization_id where o.partner_entry_id in ('test-enterprise-alpha','test-enterprise-beta')),2,'each real organization owns its own establishment');
select is(
  (select clerk_user_id from public.organization_memberships where organization_id=(select id from public.organizations where partner_entry_id='test-enterprise-alpha') and member_role='owner'),
  'clerk-owner-a',
  'verified applicant, not reviewing admin, receives initial ownership');
-- Published action triggers enforce the same service-role boundary as the API.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"enterprise-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
insert into public.actions(id,created_by_clerk_id,organizer_id,organizer_type,action_date,action_phase,status,published_at,location_label,moderation_visibility,access_mode, volunteers_count)
values
  ('00000000-0000-4000-8000-000000000141','clerk-owner-a','alpha-ref','company','2026-11-20','post_action_complete','approved',now(),'Alpha site','visible','public', 1),
  ('00000000-0000-4000-8000-000000000142','clerk-owner-b','beta-ref','company','2026-11-21','post_action_complete','approved',now(),'Beta site','visible','public', 1),
  ('00000000-0000-4000-8000-000000000143','clerk-owner-a',null,'spontaneous','2026-11-22','post_action_complete','approved',now(),'Spontaneous action','visible','public', 1);
insert into public.actions(id,created_by_clerk_id,organizer_id,organizer_type,action_date,action_phase,status,published_at,event_start_at,location_label,moderation_visibility,access_mode,volunteers_count)
values ('00000000-0000-4000-8000-000000000144','clerk-owner-a','alpha-ref','company',current_date+10,'pre_action','approved',now(),now()+interval '10 days','Alpha upcoming action','visible','public',1);
update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object('coorganizers',jsonb_build_array(
  jsonb_build_object('structureKey','00000000-0000-4000-8000-000000000201','organizerType','company','organizerId','alpha-ref','name','Entreprise Alpha','expectedParticipants',2),
  jsonb_build_object('structureKey','00000000-0000-4000-8000-000000000202','organizerType','company','organizerId','beta-ref','name','Entreprise Beta','expectedParticipants',3))))
where id='00000000-0000-4000-8000-000000000141';
update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object('coorganizers',jsonb_build_array(
  jsonb_build_object('structureKey','00000000-0000-4000-8000-000000000203','organizerType','company','organizerId','alpha-ref','name','Entreprise Alpha','expectedParticipants',2))))
where id='00000000-0000-4000-8000-000000000143';
insert into public.profiles(id,display_name)
values ('clerk-owner-a','Alpha owner'),('clerk-alpha-member','Alpha member'),('clerk-successor','Alpha successor'),('clerk-no-consent','No consent')
on conflict (id) do nothing;
select set_config('cmm.profile_handle_mutation','change',true);
update public.profiles
set handle='alpha_owner', previous_handle='alpha_owner_old', previous_handle_expires_at='2100-01-01 00:00:00+00'::timestamptz
where id='clerk-owner-a';
update public.profiles
set handle='alpha_member', previous_handle='alpha_member_old', previous_handle_expires_at='2000-01-01 00:00:00+00'::timestamptz
where id='clerk-alpha-member';
update public.profiles
set handle='alpha_successor', previous_handle=null, previous_handle_expires_at=null
where id='clerk-successor';
update public.profiles set handle='alpha_no_consent' where id='clerk-no-consent';
select set_config('cmm.profile_handle_mutation','',true);
insert into public.action_registrations(action_id,user_id,registration_status,registration_source)
values
  ('00000000-0000-4000-8000-000000000144','clerk-owner-a','confirmed','group_form'),
  ('00000000-0000-4000-8000-000000000144','clerk-alpha-member','confirmed','group_form'),
  ('00000000-0000-4000-8000-000000000144','clerk-successor','confirmed','group_form'),
  ('00000000-0000-4000-8000-000000000144','clerk-no-consent','confirmed','group_form');
insert into public.action_participant_visibility_consents(action_id,user_id,consented_at,age_eligible)
values
  ('00000000-0000-4000-8000-000000000144','clerk-owner-a',now(),true),
  ('00000000-0000-4000-8000-000000000144','clerk-alpha-member',now(),true),
  ('00000000-0000-4000-8000-000000000144','clerk-successor',now(),true);
reset role;
select lives_ok($test$select public.link_organization_action((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a','00000000-0000-4000-8000-000000000141',null::uuid,'00000000-0000-4000-8000-000000000151')$test$,'Alpha owner links an action belonging to Alpha');
select lives_ok($test$select public.link_organization_action((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-b','00000000-0000-4000-8000-000000000142',null::uuid,'00000000-0000-4000-8000-000000000152')$test$,'Beta owner links an action belonging to Beta');
select lives_ok($test$insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state) values((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-alpha-member','member','active')$test$,'Alpha member receives a persisted active membership');
select is((public.read_organization_member_collections((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-alpha-member',0)->'actions'->0->>'id'),'00000000-0000-4000-8000-000000000141','active member sees its organization collection without raw identity fields');
select is((public.read_organization_member_collections((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-alpha-member',0)->'link_candidates'),'[]'::jsonb,'member projection cannot expose organization link candidates');
select ok((public.read_organization_member_collections((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-alpha-member',0)::text not like '%clerk-alpha-member%'),'member projection excludes raw Clerk identity');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-alpha-member',null,null,'2026-01-01','2027-01-01',10)),2,'active member can read its organization primary and verified co-organized report scope');
select throws_ok($test$select public.read_organization_member_collections((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-alpha-member',0)$test$,'42501','scope unavailable','Alpha member cannot read Beta collections');
select throws_ok($test$select public.link_organization_action((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a','00000000-0000-4000-8000-000000000142',null::uuid,'00000000-0000-4000-8000-000000000153')$test$,'42501','action unavailable','Alpha cannot attach Beta action');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a',null,null,'2026-01-01','2027-01-01',10)),2,'Alpha report scope includes its primary action and verified co-organized action');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-b',null,null,'2026-01-01','2027-01-01',10) where action_id='00000000-0000-4000-8000-000000000142'),1,'Beta primary action appears once in its report scope');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-b',null,null,'2026-01-01','2027-01-01',10)),2,'a verified co-organizer receives collective action scope without duplicating canonical actions');
select is((select organizer_id from public.actions where id='00000000-0000-4000-8000-000000000143'),null::text,'a spontaneous action has no primary organization attribution');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a',null,null,'2026-01-01','2027-01-01',10) where action_id='00000000-0000-4000-8000-000000000143'),1,'an explicitly declared co-organizer includes a spontaneous action in collective reporting once');
select is((select count(*)::integer from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a',null,null,'2026-01-01','2027-01-01',10)),2,'personal spontaneous attribution remains distinct while its co-organizer receives collective report scope');
select throws_ok($test$select * from public.organization_report_action_ids((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-a',null,null,'2026-01-01','2027-01-01',10)$test$,'42501','scope unavailable','Alpha cannot query Beta report scope');
select is(
  (select count(*)::integer from public.list_my_organizations('clerk-owner-a')),
  1,
  'an owner lists only their own active organization');
select throws_ok($test$select * from public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-a',0)$test$,'42501','scope unavailable','membership in another organization cannot read its workspace');
select lives_ok($test$select public.mutate_organization_membership((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a','invite',null::uuid,'clerk-successor','manager',null::uuid,'00000000-0000-4000-8000-000000000121')$test$,'owner can invite a targeted manager');
select is((select count(*)::integer from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a')),3,'owner sees both active members and its pending invitation');
select results_eq(
  $actual$select previous_handle,previous_handle_expires_at
    from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a')
    where membership_id=(select id from public.organization_memberships where clerk_user_id='clerk-owner-a')$actual$,
  $expected$select 'alpha_owner_old'::text,'2100-01-01 00:00:00+00'::timestamptz$expected$,
  'team projection returns the active previous handle and its exact expiry');
select results_eq(
  $actual$select previous_handle,previous_handle_expires_at
    from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a')
    where membership_id in (select id from public.organization_memberships where clerk_user_id in ('clerk-alpha-member','clerk-successor'))
    order by membership_id$actual$,
  $expected$select null::text,null::timestamptz union all select null::text,null::timestamptz$expected$,
  'team projection returns null for an expired previous handle and an absent previous handle');
select is(
  (select registered_count from public.load_public_action_participant_visibility('00000000-0000-4000-8000-000000000144')),
  4,
  'public action projection counts confirmed registrations independently from visibility consent');
select results_eq(
  $actual$select value from jsonb_array_elements((select profiles from public.load_public_action_participant_visibility('00000000-0000-4000-8000-000000000144')))
    order by value->>'displayName',value->>'handle'$actual$,
  $expected$select value from (values
      (jsonb_build_object('displayName','alpha_member','handle','alpha_member','previousHandle',null,'previousHandleExpiresAt',null,'avatarUrl',null)),
      (jsonb_build_object('displayName','alpha_owner','handle','alpha_owner','previousHandle','alpha_owner_old','previousHandleExpiresAt','2100-01-01 00:00:00+00'::timestamptz,'avatarUrl',null)),
      (jsonb_build_object('displayName','alpha_successor','handle','alpha_successor','previousHandle',null,'previousHandleExpiresAt',null,'avatarUrl',null))
    ) as expected(value)
    order by value->>'displayName',value->>'handle'$expected$,
  'public action projection returns active handle history, omits expired and absent values, and excludes unconsented identities');
select is(
  (select profiles from public.load_public_action_participant_visibility('00000000-0000-4000-8000-000000000142')),
  '[]'::jsonb,
  'public action projection does not leak participants or consent across action scopes');
select results_eq(
  $actual$select membership_id,member_role,state from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a') order by state,member_role,membership_id$actual$,
  $expected$select membership.id,expected.member_role,expected.state
    from (values
      ('clerk-owner-a','owner','active'),
      ('clerk-alpha-member','member','active'),
      ('clerk-successor','manager','pending')
    ) as expected(clerk_user_id,member_role,state)
    join public.organization_memberships membership on membership.clerk_user_id=expected.clerk_user_id
    where membership.organization_id=(select id from public.organizations where partner_entry_id='test-enterprise-alpha')
    order by expected.state,expected.member_role,membership.id$expected$,
  'owner roster contains Alpha owner, Alpha member and pending manager with their expected roles and states');
select lives_ok($test$select public.mutate_organization_membership((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-successor','accept',(select id from public.organization_memberships where clerk_user_id='clerk-successor'),null::text,null::text,null::uuid,'00000000-0000-4000-8000-000000000122')$test$,'invited account can accept only its own invitation');
select is((select count(*)::integer from public.organization_memberships where clerk_user_id='clerk-successor' and state='active' and member_role='manager'),1,'acceptance activates the invited manager');
select is((select count(*)::integer from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-successor')),3,'ordinary active manager can read all three active team members');
select results_eq(
  $actual$select membership_id,member_role,state from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-successor') order by state,member_role,membership_id$actual$,
  $expected$select membership.id,expected.member_role,expected.state
    from (values
      ('clerk-owner-a','owner','active'),
      ('clerk-alpha-member','member','active'),
      ('clerk-successor','manager','active')
    ) as expected(clerk_user_id,member_role,state)
    join public.organization_memberships membership on membership.clerk_user_id=expected.clerk_user_id
    where membership.organization_id=(select id from public.organizations where partner_entry_id='test-enterprise-alpha')
    order by expected.state,expected.member_role,membership.id$expected$,
  'manager roster contains owner, Alpha member and accepted successor with their expected roles and active states');
select throws_ok($test$select * from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-a')$test$,'42501','scope unavailable','Alpha member cannot read the real Beta roster');
select lives_ok($test$select public.mutate_organization_membership((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a','invite',null::uuid,'clerk-member-c','member',null::uuid,'00000000-0000-4000-8000-000000000124')$test$,'owner can invite an ordinary member');
select lives_ok($test$select public.mutate_organization_membership((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-member-c','accept',(select id from public.organization_memberships where clerk_user_id='clerk-member-c'),null::text,null::text,null::uuid,'00000000-0000-4000-8000-000000000125')$test$,'ordinary invitee can accept only its own invitation');
select is((select count(*)::integer from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-member-c')),4,'ordinary active member can read all four active team members');
select results_eq(
  $actual$select membership_id,member_role,state from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-member-c') order by state,member_role,membership_id$actual$,
  $expected$select membership.id,expected.member_role,expected.state
    from (values
      ('clerk-owner-a','owner','active'),
      ('clerk-alpha-member','member','active'),
      ('clerk-successor','manager','active'),
      ('clerk-member-c','member','active')
    ) as expected(clerk_user_id,member_role,state)
    join public.organization_memberships membership on membership.clerk_user_id=expected.clerk_user_id
    where membership.organization_id=(select id from public.organizations where partner_entry_id='test-enterprise-alpha')
    order by expected.state,expected.member_role,membership.id$expected$,
  'member roster contains owner, Alpha member, successor and current member with their expected roles and active states');
select ok(not exists(select 1 from public.read_organization_team_members((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-member-c') m cross join lateral jsonb_object_keys(to_jsonb(m)) as keys(key) where keys.key='clerk_user_id'),'team projection contains no raw Clerk account identifier');
select lives_ok($test$select public.leave_organization((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-member-c','00000000-0000-4000-8000-000000000126')$test$,'active member can leave its organization');
select lives_ok($test$select public.leave_organization((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-member-c','00000000-0000-4000-8000-000000000126')$test$,'leave request replay is idempotent');
select is((select state from public.organization_memberships where clerk_user_id='clerk-member-c'),'revoked','leaving revokes only the caller membership');
select throws_ok($test$select public.leave_organization((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-b','00000000-0000-4000-8000-000000000161')$test$,'22023','last owner','last active owner cannot leave before responsibility is transferred');
select lives_ok($test$select public.mutate_organization_membership((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-owner-a','transfer_owner',(select id from public.organization_memberships where clerk_user_id='clerk-successor'),null::text,null::text,null::uuid,'00000000-0000-4000-8000-000000000123')$test$,'owner can atomically transfer responsibility to an active manager');
select is((select member_role from public.organization_memberships where clerk_user_id='clerk-owner-a'),'manager','former owner becomes a manager after transfer');
select is((select member_role from public.organization_memberships where clerk_user_id='clerk-successor'),'owner','successor becomes the organization owner');
update public.organizations set disabled_at=now() where partner_entry_id='test-enterprise-alpha';
select is((select count(*)::integer from public.list_my_organizations('clerk-successor')),0,'disabled organization is absent from the active membership listing');
select throws_ok($test$select * from public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-successor',0)$test$,'42501','scope unavailable','disabled organization blocks workspace reads');
select throws_ok($test$select public.mutate_organization_membership((select id from public.organizations where partner_entry_id='test-enterprise-alpha'),'clerk-successor','invite',null::uuid,'clerk-new-member','member',null::uuid,'00000000-0000-4000-8000-000000000171')$test$,'42501','organization unavailable','disabled organization blocks membership mutations');
update public.partner_onboarding_requests set status='rejected' where id='00000000-0000-4000-8000-000000000102';
select is((select count(*)::integer from public.list_my_organizations('clerk-owner-b')),0,'revoked mandate removes the organization from its owner listing');
select throws_ok($test$select * from public.read_organization_workspace((select id from public.organizations where partner_entry_id='test-enterprise-beta'),'clerk-owner-b',0)$test$,'42501','scope unavailable','revoked mandate blocks workspace reads');
select is((select count(*)::integer from public.list_my_organizations('clerk-member-c')),0,'revoked membership cannot be listed after a member leaves');
select * from finish();
rollback;
