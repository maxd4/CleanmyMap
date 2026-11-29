-- PostgreSQL behavior for organization-only Actions, access isolation and retained registrations.
begin;
select plan(14);

insert into public.partner_onboarding_requests(
  id,submitted_by_user_id,organization_name,organization_type,legal_identity,
  contact_name,contact_channel,contact_details,motivation,status,creator_state
) values
  ('00000000-0000-4000-8000-000000000601','clerk-internal-owner-a','Internal Alpha','entreprise','internal-alpha-ref','Alpha owner','email','alpha-internal@example.test','Internal action proof','accepted','accepted'),
  ('00000000-0000-4000-8000-000000000602','clerk-internal-owner-b','Internal Beta','entreprise','internal-beta-ref','Beta owner','email','beta-internal@example.test','Internal action proof','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values
  ('test-enterprise-internal-alpha','00000000-0000-4000-8000-000000000601','accepted',now(),'admin-reviewer','{"name":"Internal Alpha"}'),
  ('test-enterprise-internal-beta','00000000-0000-4000-8000-000000000602','accepted',now(),'admin-reviewer','{"name":"Internal Beta"}');
select public.bootstrap_organization('test-enterprise-internal-alpha','internal-alpha-ref','clerk-internal-owner-a','00000000-0000-4000-8000-000000000611');
select public.bootstrap_organization('test-enterprise-internal-beta','internal-beta-ref','clerk-internal-owner-b','00000000-0000-4000-8000-000000000612');
insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
select id,'clerk-internal-member-a','member','active' from public.organizations where partner_entry_id='test-enterprise-internal-alpha';

set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"internal-action-proof"}',true);
select ok(has_function_privilege('service_role','public.mutate_internal_action_registration(uuid,uuid,text,text,text,text)','EXECUTE'),'server can invoke internal registration mutation');
select ok(not has_function_privilege('authenticated','public.mutate_internal_action_registration(uuid,uuid,text,text,text,text)','EXECUTE'),'browser cannot invoke internal registration mutation');

select lives_ok($test$
  select * from public.create_action_with_relations(
    jsonb_build_object(
      'created_by_clerk_id','clerk-internal-owner-a','actor_name','Alpha owner',
      'organizer_type','company','organizer_id','internal-alpha-ref','organizer_name','Internal Alpha',
      'client_request_id','internal-action-create','action_date',current_date+10,
      'location_label','Alpha internal collection','latitude',48.85,'longitude',2.35,
      'volunteers_count',10,'duration_minutes',60,'status','approved','action_phase','pre_action',
      'published_at',now(),'access_mode','internal',
      '_enterprise_organization_link',jsonb_build_object(
        'organization_id',(select id from public.organizations where partner_entry_id='test-enterprise-internal-alpha'),
        'site_id',null,'request_id','00000000-0000-4000-8000-000000000613'
      )
    ),
    jsonb_build_array(jsonb_build_object('organizer_clerk_id','clerk-internal-owner-a','organizer_label','Alpha owner','is_primary',true)),
    '[]'::jsonb,'clerk-internal-owner-a','internal-action-create','internal-action-fingerprint',true
  )
$test$,'canonical Action creation attaches an internal collection to its verified organization');

reset role;
set local role anon;
select is((select count(*)::integer from public.actions where client_request_id='internal-action-create'),0,'anonymous direct lookup cannot discover an internal collection');
reset role;
set local role service_role;
select ok(not exists(select 1 from public.actions_map_feed() feed where feed.id=(select id from public.actions where client_request_id='internal-action-create')),'public map projection excludes an internal collection');

select throws_ok($test$
  select * from public.mutate_internal_action_registration(
    (select id from public.actions where client_request_id='internal-action-create'),
    (select id from public.organizations where partner_entry_id='test-enterprise-internal-beta'),
    'clerk-internal-owner-b','join','pending','group_form'
  )
$test$,'42501','scope unavailable','another organization cannot join this internal collection');

select is((select registration_status from public.mutate_internal_action_registration(
  (select id from public.actions where client_request_id='internal-action-create'),
  (select id from public.organizations where partner_entry_id='test-enterprise-internal-alpha'),
  'clerk-internal-member-a','join','pending','group_form')),'pending','active member can register through the internal Actions owner');
select is((select count(*)::integer from public.action_registrations where action_id=(select id from public.actions where client_request_id='internal-action-create') and user_id='clerk-internal-member-a'),1,'repeated member access retains one registration row');
update public.actions set access_mode='invite_link'
 where client_request_id='internal-action-create';
select is((select registration_status from public.mutate_internal_action_registration(
  (select id from public.actions where client_request_id='internal-action-create'),
  (select id from public.organizations where partner_entry_id='test-enterprise-internal-alpha'),
  'clerk-internal-member-a','cancel',null,null)),'cancelled','active member can cancel after the collection visibility changes');

update public.actions set access_mode='internal'
 where client_request_id='internal-action-create';
select lives_ok($test$select public.mutate_organization_membership(
  (select id from public.organizations where partner_entry_id='test-enterprise-internal-alpha'),
  'clerk-internal-owner-a','revoke',
  (select id from public.organization_memberships where clerk_user_id='clerk-internal-member-a'),
  null,null,null,'00000000-0000-4000-8000-000000000614')$test$,'revocation is serialized through the existing organization membership owner');
select throws_ok($test$
  select * from public.mutate_internal_action_registration(
    (select id from public.actions where client_request_id='internal-action-create'),
    (select id from public.organizations where partner_entry_id='test-enterprise-internal-alpha'),
    'clerk-internal-member-a','join','pending','group_form'
  )
$test$,'42501','scope unavailable','revoked membership cannot access or rejoin the internal collection');

update public.actions set access_mode='invite_link'
 where client_request_id='internal-action-create';
select is((select count(*)::integer from public.action_registrations where action_id=(select id from public.actions where client_request_id='internal-action-create') and user_id='clerk-internal-member-a' and registration_status='cancelled'),1,'the active member can cancel after visibility changes and the historical registration is retained');

select lives_ok($test$select * from public.create_action_with_relations(
  jsonb_build_object('created_by_clerk_id','clerk-internal-owner-a','actor_name','Alpha owner',
    'organizer_type','company','organizer_id','internal-alpha-ref','organizer_name','Internal Alpha',
    'client_request_id','explicit-invite-action','action_date',current_date+11,'location_label','Invitation collection',
    'volunteers_count',3,'duration_minutes',30,'status','approved','action_phase','pre_action',
    'published_at',now(),'access_mode','invite_link'),
  jsonb_build_array(jsonb_build_object('organizer_clerk_id','clerk-internal-owner-a','organizer_label','Alpha owner','is_primary',true)),
  '[]'::jsonb,'clerk-internal-owner-a','explicit-invite-action','explicit-invite-fingerprint',true
)$test$,'existing invitation creation remains an explicit invite_link action');
select is((select access_mode from public.actions where client_request_id='explicit-invite-action'),'invite_link','invite_link is never implicitly changed into internal');

select * from finish();
rollback;
