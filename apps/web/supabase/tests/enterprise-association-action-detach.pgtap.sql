-- Association actions retain their canonical identity across audited detach and relink.
begin;
select plan(13);
select set_config('request.jwt.claims','{"role":"service_role","sub":"association-detach-proof"}',true);
insert into public.partner_onboarding_requests(
  id,submitted_by_user_id,organization_name,organization_type,legal_identity,
  contact_name,contact_channel,contact_details,motivation,status,creator_state
) values ('00000000-0000-4000-8000-000000000221','clerk-association-owner',
  'Association proof','association','association-proof-ref','Association Owner','email',
  'association@example.test','Transaction proof fixture','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values ('test-association-detach','00000000-0000-4000-8000-000000000221','accepted',now(),'admin-reviewer','{"name":"Association proof"}');

select lives_ok($test$
  select public.bootstrap_organization('test-association-detach','association-proof-ref','admin-reviewer',
    '00000000-0000-4000-8000-000000000222')
$test$,'verified association bootstraps');
insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
select id,'clerk-association-member','member','active' from public.organizations where partner_entry_id='test-association-detach';

select set_config('test.association_org',(select id::text from public.organizations where partner_entry_id='test-association-detach'),true);
set local role service_role;
select lives_ok($test$
  select * from public.create_action_with_relations(
    jsonb_build_object(
      'created_by_clerk_id','clerk-association-owner','actor_name','Association Owner',
      'organizer_type','association','organizer_id','association-proof-ref','organizer_name','Association proof',
      'client_request_id','association-detach-create','action_date',current_date+10,
      'location_label','Association proof location','waste_kg',0,'cigarette_butts',0,
      'volunteers_count',1,'duration_minutes',0,'status','pending','action_phase','pre_action','access_mode','public',
      '_enterprise_organization_link',jsonb_build_object(
        'organization_id',current_setting('test.association_org')::uuid,
        'site_id',null,'request_id','00000000-0000-4000-8000-000000000223'::uuid
      )
    ),
    '[{"organizer_clerk_id":"clerk-association-owner","organizer_label":"Association Owner","is_primary":true}]'::jsonb,
    '[]'::jsonb,'clerk-association-owner','association-detach-create','association-detach-fingerprint',true
  )
$test$,'canonical creation atomically links the association action');
reset role;
select set_config('test.association_action',(select id::text from public.actions where client_request_id='association-detach-create'),true);
select is((select count(*)::integer from public.action_organizations l join public.actions a on a.id=l.action_id
  where a.client_request_id='association-detach-create'),1,'one canonical association link exists');
set local role service_role;
select throws_ok($test$
  select public.unlink_organization_action(
    current_setting('test.association_org')::uuid,'clerk-association-member',
    current_setting('test.association_action')::uuid,null,
    '00000000-0000-4000-8000-000000000224')
$test$,'42501','manager required','member cannot detach');
reset role;
set local role service_role;
select lives_ok($test$
  select public.unlink_organization_action(
    current_setting('test.association_org')::uuid,'clerk-association-owner',
    current_setting('test.association_action')::uuid,null,
    '00000000-0000-4000-8000-000000000225')
$test$,'owner detaches the association action');
reset role;
select is((select count(*)::integer from public.action_organizations l join public.actions a on a.id=l.action_id
  where a.client_request_id='association-detach-create'),0,'detach removes the link');
select is((select count(*)::integer from public.actions where client_request_id='association-detach-create'),1,'canonical action survives');
set local role service_role;
select lives_ok($test$
  select public.unlink_organization_action(
    current_setting('test.association_org')::uuid,'clerk-association-owner',
    current_setting('test.association_action')::uuid,null,
    '00000000-0000-4000-8000-000000000225')
$test$,'exact detach retry replays');
reset role;
select is((select count(*)::integer from public.organization_audit where request_id='00000000-0000-4000-8000-000000000225'
  and operation='unlink_action'),1,'detach has one audit record');
set local role service_role;
select lives_ok($test$
  select public.link_organization_action(
    current_setting('test.association_org')::uuid,'clerk-association-owner',
    current_setting('test.association_action')::uuid,null,
    '00000000-0000-4000-8000-000000000226')
$test$,'owner relinks the same canonical action');
reset role;
select is((select count(*)::integer from public.action_organizations l join public.actions a on a.id=l.action_id
  where a.client_request_id='association-detach-create'),1,'relink preserves one canonical association');
-- Internal actions must retain their organization boundary even for the owner.
update public.actions set access_mode='internal' where id=current_setting('test.association_action')::uuid;
set local role service_role;
select throws_ok($test$
  select public.unlink_organization_action(current_setting('test.association_org')::uuid,'clerk-association-owner',
    current_setting('test.association_action')::uuid,null,'00000000-0000-4000-8000-000000000227')
$test$,'23514','internal action cannot be detached from its organization','internal action cannot be detached');
reset role;
select is((select count(*)::integer from public.action_organizations where action_id=current_setting('test.association_action')::uuid),
  1,'internal action retains its organization boundary');
select * from finish();
rollback;
