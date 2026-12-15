-- PostgreSQL behavior for organization-only Actions, access isolation and retained registrations.
begin;
select plan(39);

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
insert into public.organization_sites(id,organization_id,name)
select '00000000-0000-4000-8000-000000000615',id,'Alpha authorized site'
from public.organizations where partner_entry_id='test-enterprise-internal-alpha';
select set_config('test.internal_alpha_org_id',(select id::text from public.organizations where partner_entry_id='test-enterprise-internal-alpha'),true);
select set_config('test.internal_beta_org_id',(select id::text from public.organizations where partner_entry_id='test-enterprise-internal-beta'),true);
select set_config('test.internal_member_id',(select id::text from public.organization_memberships where clerk_user_id='clerk-internal-member-a'),true);
select set_config('test.internal_site_id','00000000-0000-4000-8000-000000000615',true);
select is((select clerk_user_id from public.organization_memberships
  where organization_id=current_setting('test.internal_alpha_org_id')::uuid and member_role='owner' and state='active'),
  'clerk-internal-owner-a','Alpha fixture owner is the verified organization owner');
select ok(current_setting('test.internal_alpha_org_id')::uuid <> current_setting('test.internal_beta_org_id')::uuid
  and exists(select 1 from public.organization_memberships
    where organization_id=current_setting('test.internal_beta_org_id')::uuid
      and clerk_user_id='clerk-internal-owner-b' and member_role='owner' and state='active'),
  'Beta fixture has its own verified owner and distinct organization identity');
select is((select count(*)::integer from public.organization_memberships
  where id=current_setting('test.internal_member_id')::uuid and organization_id=current_setting('test.internal_alpha_org_id')::uuid
    and clerk_user_id='clerk-internal-member-a' and member_role='member' and state='active'),
  1,'internal fixture actor is an active Alpha member');
select ok(not has_table_privilege('service_role','public.organizations','select'),
  'fixture preparation does not require broad organization table reads for service_role');

set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"internal-action-proof"}',true);
select ok(has_function_privilege('service_role','public.mutate_internal_action_registration(uuid,uuid,text,text,text,text)','EXECUTE'),'server can invoke internal registration mutation');
select ok(not has_function_privilege('authenticated','public.mutate_internal_action_registration(uuid,uuid,text,text,text,text)','EXECUTE'),'browser cannot invoke internal registration mutation');
select ok(has_function_privilege('service_role','public.resolve_organization_action_ref(uuid,text,uuid)','EXECUTE'),'server can resolve a verified organization action reference');
select ok(not has_function_privilege('authenticated','public.resolve_organization_action_ref(uuid,text,uuid)','EXECUTE'),'browser cannot invoke private organization reference resolution');
select is(public.resolve_organization_action_ref(current_setting('test.internal_alpha_org_id')::uuid,'clerk-internal-owner-a',current_setting('test.internal_site_id')::uuid),'internal-alpha-ref','active owner resolves only the verified organization reference and authorized site');
select throws_ok($test$select public.resolve_organization_action_ref(current_setting('test.internal_alpha_org_id')::uuid,'clerk-internal-member-a',current_setting('test.internal_site_id')::uuid)$test$,'42501','organization unavailable','active members cannot resolve an organization action reference');
select throws_ok($test$select public.resolve_organization_action_ref(current_setting('test.internal_alpha_org_id')::uuid,'clerk-internal-owner-a','00000000-0000-4000-8000-000000000699'::uuid)$test$,'42501','organization unavailable','owners cannot resolve an action reference for an unrelated site');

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
        'organization_id',current_setting('test.internal_alpha_org_id'),
        'site_id','00000000-0000-4000-8000-000000000615','request_id','00000000-0000-4000-8000-000000000613'
      )
    ),
    jsonb_build_array(jsonb_build_object('organizer_clerk_id','clerk-internal-owner-a','organizer_label','Alpha owner','is_primary',true)),
    '[]'::jsonb,'clerk-internal-owner-a','internal-action-create','internal-action-fingerprint',true
  )
$test$,'canonical Action creation attaches an internal collection to its verified organization');
reset role;
select set_config('test.internal_action_id',coalesce(
  (select id::text from public.actions where client_request_id='internal-action-create'),
  '00000000-0000-4000-8000-000000000699'),true);
select ok(has_function_privilege('service_role','public.can_read_internal_organization_action(uuid,text)','EXECUTE'),'server can check internal action access');
select ok(not has_function_privilege('authenticated','public.can_read_internal_organization_action(uuid,text)','EXECUTE'),'browser cannot supply an actor to the access check');
select ok(public.can_read_internal_organization_action(current_setting('test.internal_action_id')::uuid,'clerk-internal-owner-a'),'active owner can read the linked internal action');
select ok(public.can_read_internal_organization_action(current_setting('test.internal_action_id')::uuid,'clerk-internal-member-a'),'active member can read the linked internal action');
select ok(not public.can_read_internal_organization_action(current_setting('test.internal_action_id')::uuid,'clerk-internal-owner-b'),'foreign owner cannot read the internal action');
insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state,site_id)
select id,'clerk-internal-site-manager','site_manager','active',current_setting('test.internal_site_id')::uuid
from public.organizations where id=current_setting('test.internal_alpha_org_id')::uuid;
select ok(public.can_read_internal_organization_action(current_setting('test.internal_action_id')::uuid,'clerk-internal-site-manager'),'site manager can read the matching site');
insert into public.organization_sites(id,organization_id,name)
values ('00000000-0000-4000-8000-000000000616',current_setting('test.internal_alpha_org_id')::uuid,'Other site');
update public.organization_memberships set site_id='00000000-0000-4000-8000-000000000616' where clerk_user_id='clerk-internal-site-manager';
select ok(not public.can_read_internal_organization_action(current_setting('test.internal_action_id')::uuid,'clerk-internal-site-manager'),'site manager cannot read another site');
update public.organization_memberships set state='revoked' where clerk_user_id='clerk-internal-member-a';
select ok(not public.can_read_internal_organization_action(current_setting('test.internal_action_id')::uuid,'clerk-internal-member-a'),'revocation removes internal action access');
update public.organization_memberships set state='active' where clerk_user_id='clerk-internal-member-a';
select is((select count(*)::integer from public.actions where id=current_setting('test.internal_action_id')::uuid),
  1,'canonical internal Action creation persisted exactly one action');
select is((select site_id from public.action_organizations where action_id=current_setting('test.internal_action_id')::uuid),current_setting('test.internal_site_id')::uuid,'authorized establishment is attached during canonical creation');
select throws_ok($test$
  update public.actions set organizer_type='association',organizer_id='forged-organizer-ref'
  where client_request_id='internal-action-create'
$test$,'23514','linked action organizer identity is immutable','a linked collection cannot be reassigned to a forged organizer');
select throws_ok($test$select * from public.create_action_with_relations(
  jsonb_build_object('created_by_clerk_id','clerk-internal-owner-a','actor_name','Alpha owner',
    'organizer_type','company','organizer_id','forged-organizer-ref','organizer_name','Forged company',
    'client_request_id','forged-internal-action','action_date',current_date+12,'location_label','Forged collection',
    'volunteers_count',2,'duration_minutes',30,'status','approved','action_phase','pre_action',
    'published_at',now(),'access_mode','internal',
    '_enterprise_organization_link',jsonb_build_object(
      'organization_id',current_setting('test.internal_alpha_org_id'),
      'site_id',current_setting('test.internal_site_id'),'request_id','00000000-0000-4000-8000-000000000616')),
  jsonb_build_array(jsonb_build_object('organizer_clerk_id','clerk-internal-owner-a','organizer_label','Alpha owner','is_primary',true)),
  '[]'::jsonb,'clerk-internal-owner-a','forged-internal-action','forged-internal-fingerprint',true
)$test$,'42501','action unavailable','canonical creation rejects client-supplied organizer identity that differs from the verified organization');
reset role;

reset role;
set local role anon;
select set_config('request.jwt.claims','{"role":"anon"}',true);
select set_config('request.jwt.claim.role','anon',true);
do $test$
declare v_count integer;
begin
  begin
    select count(*)::integer into v_count from public.actions where client_request_id='internal-action-create';
    perform set_config('test.internal_anon_direct_lookup',v_count::text,true);
  exception when insufficient_privilege then
    perform set_config('test.internal_anon_direct_lookup','DENIED',true);
  end;
end;
$test$;
select ok(current_setting('test.internal_anon_direct_lookup') in ('DENIED','0'),'anonymous direct lookup cannot discover an internal collection');
reset role;
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"clerk-internal-member-a"}',true);
select set_config('request.jwt.claim.role','authenticated',true);
do $test$
declare v_count integer;
begin
  begin
    select count(*)::integer into v_count from public.actions where client_request_id='internal-action-create';
    perform set_config('test.internal_authenticated_direct_lookup',v_count::text,true);
  exception when insufficient_privilege then
    perform set_config('test.internal_authenticated_direct_lookup','DENIED',true);
  end;
end;
$test$;
select ok(current_setting('test.internal_authenticated_direct_lookup') in ('DENIED','0'),'authenticated direct lookup cannot discover an internal collection');
select ok(not has_function_privilege('authenticated','public.mutate_internal_action_registration(uuid,uuid,text,text,text,text)','EXECUTE'),'authenticated clients cannot invoke the internal registration RPC directly');
reset role;
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role","sub":"internal-action-proof"}',true);
select set_config('request.jwt.claim.role','service_role',true);
select ok(((public.read_organization_member_collections(
  current_setting('test.internal_alpha_org_id')::uuid,
  'clerk-internal-member-a',0)->'actions') @> jsonb_build_array(jsonb_build_object('id',current_setting('test.internal_action_id')::uuid)))
  and exists(select 1 from public.actions where id=current_setting('test.internal_action_id')::uuid),
  'authorized active member can discover the internal collection through the private organization projection');
select throws_ok($test$select public.read_organization_member_collections(
  current_setting('test.internal_beta_org_id')::uuid,
  'clerk-internal-owner-b',0)$test$,'42501','scope unavailable','another organization cannot discover the internal collection through its private projection');
select ok(exists(select 1 from public.actions where id=current_setting('test.internal_action_id')::uuid)
  and not exists(select 1 from public.actions_map_feed() feed where feed.id=current_setting('test.internal_action_id')::uuid),
  'public map projection excludes the successfully created internal collection');

select throws_ok($test$
  select * from public.mutate_internal_action_registration(
    current_setting('test.internal_action_id')::uuid,
    current_setting('test.internal_beta_org_id')::uuid,
    'clerk-internal-owner-b','join','pending','group_form'
  )
$test$,'42501','scope unavailable','another organization cannot join this internal collection');

select is((select registration_status from public.mutate_internal_action_registration(
  current_setting('test.internal_action_id')::uuid,
  current_setting('test.internal_alpha_org_id')::uuid,
  'clerk-internal-member-a','join','pending','group_form')),'pending','active member can register through the internal Actions owner');
reset role;
select is((select count(*)::integer from public.action_registrations where action_id=current_setting('test.internal_action_id')::uuid and user_id='clerk-internal-member-a'),1,'repeated member access retains one registration row');
update public.actions set access_mode='invite_link'
 where client_request_id='internal-action-create';
set local role service_role;
select is((select registration_status from public.mutate_internal_action_registration(
  current_setting('test.internal_action_id')::uuid,
  current_setting('test.internal_alpha_org_id')::uuid,
  'clerk-internal-member-a','cancel',null,null)),'cancelled','active member can cancel after the collection visibility changes');

reset role;
update public.actions set access_mode='internal'
 where client_request_id='internal-action-create';
set local role service_role;
select lives_ok($test$select public.mutate_organization_membership(
  current_setting('test.internal_alpha_org_id')::uuid,
  'clerk-internal-owner-a','revoke',
  current_setting('test.internal_member_id')::uuid,
  null,null,null,'00000000-0000-4000-8000-000000000614')$test$,'revocation is serialized through the existing organization membership owner');
select throws_ok($test$
  select * from public.mutate_internal_action_registration(
    current_setting('test.internal_action_id')::uuid,
    current_setting('test.internal_alpha_org_id')::uuid,
    'clerk-internal-member-a','join','pending','group_form'
  )
$test$,'42501','scope unavailable','revoked membership cannot access or rejoin the internal collection');

reset role;
update public.actions set access_mode='invite_link'
 where client_request_id='internal-action-create';
reset role;
select is((select count(*)::integer from public.action_registrations where action_id=current_setting('test.internal_action_id')::uuid and user_id='clerk-internal-member-a' and registration_status='cancelled'),1,'the active member can cancel after visibility changes and the historical registration is retained');

select lives_ok($test$select * from public.create_action_with_relations(
  jsonb_build_object('created_by_clerk_id','clerk-internal-owner-a','actor_name','Alpha owner',
    'organizer_type','company','organizer_id','internal-alpha-ref','organizer_name','Internal Alpha',
    'client_request_id','explicit-invite-action','action_date',current_date+11,'location_label','Invitation collection',
    'volunteers_count',3,'duration_minutes',30,'status','approved','action_phase','pre_action',
    'published_at',now(),'access_mode','invite_link'),
  jsonb_build_array(jsonb_build_object('organizer_clerk_id','clerk-internal-owner-a','organizer_label','Alpha owner','is_primary',true)),
  '[]'::jsonb,'clerk-internal-owner-a','explicit-invite-action','explicit-invite-fingerprint',true
)$test$,'existing invitation creation remains an explicit invite_link action');
reset role;
select is((select access_mode from public.actions where client_request_id='explicit-invite-action'),'invite_link','invite_link is never implicitly changed into internal');

select * from finish();
rollback;
