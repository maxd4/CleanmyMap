begin;
select plan(22);
select set_config('cleanmymap.action_creation_provenance','real',true);
select set_config('request.jwt.claims','{"role":"service_role","sub":"unique-struct-owner"}',true);
select set_config('request.jwt.claim.role','service_role',true);

create temp table unique_struct_fixture(
  action_id uuid,
  legacy_action_id uuid,
  org_a uuid,
  org_b uuid,
  coorg_same_as_org_a uuid,
  coorg_b1 uuid,
  coorg_b2 uuid,
  homonym_1 uuid,
  homonym_2 uuid,
  partner_dir_a uuid,
  partner_dir_only uuid,
  source_revision text
);

do $$
declare
  a uuid := gen_random_uuid();
  la uuid := gen_random_uuid();
  oa uuid := gen_random_uuid();
  ob uuid := gen_random_uuid();
  k_coorg_a uuid := '11111111-1111-4111-8111-111111111101';
  k_coorg_b1 uuid := '11111111-1111-4111-8111-111111111102';
  k_coorg_b2 uuid := '11111111-1111-4111-8111-111111111103';
  k_hom1 uuid := '11111111-1111-4111-8111-111111111104';
  k_hom2 uuid := '11111111-1111-4111-8111-111111111105';
  k_part_a uuid := '22222222-2222-4222-8222-222222222201';
  k_part_only uuid := '22222222-2222-4222-8222-222222222202';
begin
  insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
    values('00000000-0000-4000-8000-000000000971','unique-struct-owner','Org A','association','unique-a','Contact','email','a@example.test','Test','accepted','accepted'),
          ('00000000-0000-4000-8000-000000000972','unique-struct-owner-b','Org B','entreprise','unique-b','Contact','email','b@example.test','Test','accepted','accepted'),
          ('00000000-0000-4000-8000-000000000973','unique-struct-owner-c','Dir Only','association','unique-c','Contact','email','c@example.test','Test','accepted','accepted');
  insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
    values('unique-dir-a','00000000-0000-4000-8000-000000000971','accepted',now(),'reviewer','{"name":"Org A","organizerDirectoryId":"unique-ref-a"}'),
          ('unique-dir-b','00000000-0000-4000-8000-000000000972','accepted',now(),'reviewer','{"name":"Org B","organizerDirectoryId":"unique-ref-b"}'),
          ('unique-dir-only','00000000-0000-4000-8000-000000000973','accepted',now(),'reviewer','{"name":"Dir Only"}');
  insert into public.organizations(id,partner_entry_id,organizer_ref,verified_by_clerk_id)
    values(oa,'unique-dir-a','unique-ref-a','reviewer'),(ob,'unique-dir-b','unique-ref-b','reviewer');
  insert into public.organization_memberships(organization_id,clerk_user_id,member_role,state)
    values(oa,'unique-struct-owner','owner','active'),(ob,'unique-struct-owner-b','owner','active');

  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_id,organizer_name,volunteers_count,data_provenance)
    values(la,'unique-struct-owner',current_date-1,'Legacy duplicate fixture','approved','post_action_complete','association','unique-ref-a','Org A',0,'real');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'coorganizers',jsonb_build_array(
      jsonb_build_object('structureKey',k_coorg_a,'name','Org A Coorg','organizerType','association','organizerId','unique-ref-a','expectedParticipants',0),
      jsonb_build_object('structureKey',k_coorg_b1,'name','Org B 1','organizerType','company','organizerId','unique-ref-b','expectedParticipants',0)
    ),
    'partners',jsonb_build_array(
      jsonb_build_object('structureKey',k_part_a,'directoryEntryId','unique-dir-a','name','Org A Partner','role','other','organizerType','association')
    ),
    'collectionContributorKeys',jsonb_build_array('00000000-0000-4000-8000-000000000001',k_coorg_b1)
  )),
  published_at=now()-interval '1 day',
  waste_kg=100,
  cigarette_butts=60
  where id=la;

  insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,organizer_type,organizer_id,organizer_name,volunteers_count,data_provenance)
    values(a,'unique-struct-owner',current_date+1,'Unique structure fixture','pending','pre_action','association','unique-ref-a','Homonyme',0,'real');
  update public.actions set preparation_data=jsonb_build_object('organizationalRelations',jsonb_build_object(
    'coorganizers',jsonb_build_array(
      jsonb_build_object('structureKey',k_coorg_a,'name','Org A Coorg','organizerType','association','organizerId','unique-ref-a','expectedParticipants',0),
      jsonb_build_object('structureKey',k_coorg_b1,'name','Org B 1','organizerType','company','organizerId','unique-ref-b','expectedParticipants',0),
      jsonb_build_object('structureKey',k_coorg_b2,'name','Org B 2','organizerType','company','organizerId','unique-ref-b','expectedParticipants',0),
      jsonb_build_object('structureKey',k_hom1,'name','Homonyme','organizerType','association','organizerId',null,'expectedParticipants',0),
      jsonb_build_object('structureKey',k_hom2,'name','Homonyme','organizerType','association','organizerId',null,'expectedParticipants',0)
    ),
    'partners',jsonb_build_array(
      jsonb_build_object('structureKey',k_part_a,'directoryEntryId','unique-dir-a','name','Org A Partner','role','other','organizerType','association'),
      jsonb_build_object('structureKey',k_part_only,'directoryEntryId','unique-dir-only','name','Dir Only','role','funding','organizerType','association')
    ),
    'collectionContributorKeys',jsonb_build_array('00000000-0000-4000-8000-000000000001',k_coorg_b1,k_hom1,k_hom2,k_part_only)
  )) where id=a;

  insert into unique_struct_fixture values(a,la,oa,ob,k_coorg_a,k_coorg_b1,k_coorg_b2,k_hom1,k_hom2,k_part_a,k_part_only,private.collection_distribution_source(la)->>'revision');
end $$;

select ok(not private.action_collection_keys_valid(a,jsonb_build_array('00000000-0000-4000-8000-000000000001',f.coorg_same_as_org_a)),
  'rejects selecting organizer and coorganizer with the same canonical organizerId')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;

select ok(not private.action_collection_keys_valid(a,jsonb_build_array(f.coorg_b1,f.coorg_b2)),
  'rejects selecting two coorganizers with the same canonical organizerId')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;

select ok(not private.action_collection_keys_valid(a,jsonb_build_array('00000000-0000-4000-8000-000000000001',f.partner_dir_a)),
  'rejects selecting organizer and directory partner resolving to the same canonical identity')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;

select throws_ok(format('select public.set_action_collection_contributors(%L,%L,%L,%L,%L)',
  action_id,'unique-struct-owner',gen_random_uuid(),
  jsonb_build_array('00000000-0000-4000-8000-000000000001',coorg_same_as_org_a)::text,
  jsonb_build_array('00000000-0000-4000-8000-000000000001',coorg_b1,homonym_1,homonym_2,partner_dir_only)::text),
  '22023','collection_contributors_invalid','RPC rejects duplicate canonical identities across roles')
from unique_struct_fixture;

select ok(private.action_collection_keys_valid(a,jsonb_build_array('00000000-0000-4000-8000-000000000001',f.coorg_b1,f.homonym_1,f.homonym_2,f.partner_dir_only)),
  'preserves homonyms without workspace and directory partner without organization workspace')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;

select is(jsonb_array_length(private.collection_distribution_structures(a)),5,
  'effective distribution keeps 5 distinct canonical structures including homonyms and directory-only partner')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;

select is(jsonb_array_length(private.collection_distribution_structures(jsonb_populate_record(a, jsonb_build_object(
  'preparation_data', jsonb_set(a.preparation_data, '{organizationalRelations,collectionContributorKeys}', jsonb_build_array('00000000-0000-4000-8000-000000000001', f.coorg_same_as_org_a, f.partner_dir_a, f.coorg_b1))
)))),2,
  'effective distribution deduplicates legacy duplicate keys across organizer, coorganizer, and partner down to 2 unique structures')
from public.actions a join unique_struct_fixture f on f.legacy_action_id=a.id;

select is((private.collection_distribution_structures(jsonb_populate_record(a, jsonb_build_object(
  'preparation_data', jsonb_set(a.preparation_data, '{organizationalRelations,collectionContributorKeys}', jsonb_build_array('00000000-0000-4000-8000-000000000001', f.coorg_same_as_org_a, f.partner_dir_a, f.coorg_b1))
)))->0->>'role'),'organizer',
  'deduplication deterministically keeps primary organizer role first')
from public.actions a join unique_struct_fixture f on f.legacy_action_id=a.id;

select throws_ok(format('select public.read_collection_distribution(%L,%L,%L,true)',legacy_action_id,'outsider',org_a),
  '42501','organization_forbidden','outsider cannot read organization collection distribution')
from unique_struct_fixture;

select is((public.read_collection_distribution(legacy_action_id,'unique-struct-owner',org_a,true)->'action'->>'waste_kg')::numeric,
  100::numeric,'raw SQL distribution snapshot preserves action waste_kg (100) before TypeScript projection')
from unique_struct_fixture;

select is((public.read_collection_distribution(legacy_action_id,'unique-struct-owner',org_a,true)->'action'->>'cigarette_butts')::numeric,
  60::numeric,'raw SQL distribution snapshot preserves action cigarette_butts (60) before TypeScript projection')
from unique_struct_fixture;

select is((select count(*)::integer from jsonb_array_elements(public.read_collection_distribution(legacy_action_id,'unique-struct-owner',org_a,true)->'structures') x where (x->>'organizationId') is not null),
  2,'raw SQL distribution structures preserve organizationId for both deduplicated workspaces')
from unique_struct_fixture;

select is(jsonb_array_length(public.read_collection_distribution(legacy_action_id,'unique-struct-owner',org_a,true)->'structures'),
  2,'raw SQL distribution exposes exactly 2 unique structures for TypeScript equal-share projection')
from unique_struct_fixture;

select ok(not private.action_collection_keys_valid(a, '{}'::jsonb), 'rejects object keys without array errors')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;
select ok(not private.action_collection_keys_valid(a, null), 'rejects SQL null keys')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;
select ok(not private.action_collection_keys_valid(a, '["invalid"]'::jsonb), 'rejects malformed UUID')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;
select ok(not private.action_collection_keys_valid(a, '[null]'::jsonb), 'rejects null elements')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;
select ok(not private.action_collection_keys_valid(jsonb_populate_record(a, '{"organizer_type":"spontaneous"}'),
  jsonb_build_array(f.coorg_b1)), 'spontaneous actions cannot select coorganizers')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;
select ok(not private.action_collection_keys_valid(jsonb_populate_record(a,
  jsonb_build_object('preparation_data', '{"organizationalRelations":{"coorganizers":{},"partners":42}}'::jsonb)),
  jsonb_build_array(f.coorg_b1)), 'malformed relation arrays fail closed')
from public.actions a join unique_struct_fixture f on f.action_id=a.id;
select ok(not has_function_privilege('service_role', 'private.action_collection_keys_valid(public.actions,jsonb)', 'execute'),
  'validation helper retains private ACL');
select ok(not has_function_privilege('service_role', 'private.collection_distribution_structures(public.actions)', 'execute'),
  'distribution helper retains private ACL');
select ok(not has_function_privilege('service_role', 'private.action_collection_canonical_identity(public.actions,text)', 'execute'),
  'identity helper is internal');

select * from finish();
rollback;
