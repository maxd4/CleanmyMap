begin;
select plan(49);
select ok((select relrowsecurity from pg_class where oid='public.organization_directory_claims'::regclass),'claims use RLS');
select ok(not has_table_privilege('authenticated','public.organization_directory_claims','SELECT'),'claims are private');
select ok(not has_table_privilege('service_role','public.organization_directory_claims','INSERT'),'claims require checked RPC');
select ok(not has_function_privilege('authenticated','public.review_organization_directory_claim(uuid,text,text,boolean,uuid,boolean)','EXECUTE'),'browser cannot approve');
select ok(not has_function_privilege('anon','public.request_organization_directory_claim(text,text)','EXECUTE'),'anonymous cannot claim');
select ok(has_function_privilege('service_role','public.request_organization_directory_claim(text,text)','EXECUTE'),'server can request');
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
values ('00000000-0000-4000-8000-000000000921','original','Directory association','association','dir-ref','Contact','email','test@example.test','Test','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values ('test-directory-convergence','00000000-0000-4000-8000-000000000921','accepted',now(),'reviewer','{"description":"Original"}');
select throws_ok($$select public.request_organization_directory_claim('missing','claimant')$$,'42501',null,'unknown entry denied');
select lives_ok($$select public.request_organization_directory_claim('test-directory-convergence','claimant')$$,'association can request');
select is(public.request_organization_directory_claim('test-directory-convergence','claimant'),
  (select id from public.organization_directory_claims where claimant='claimant' and entry_id='test-directory-convergence'),'request idempotent');
select is((select count(*)::int from public.organizations where partner_entry_id='test-directory-convergence'),0,'request grants no organization');
select throws_ok($$select public.review_organization_directory_claim(
  (select id from public.organization_directory_claims where claimant='claimant' and entry_id='test-directory-convergence'),
  'wrong','admin',true,'00000000-0000-4000-8000-000000000922',false)$$,'22023',null,'identity mismatch denied');
select lives_ok($$select public.review_organization_directory_claim(
  (select id from public.organization_directory_claims where claimant='claimant' and entry_id='test-directory-convergence'),
  'dir-ref','admin',true,'00000000-0000-4000-8000-000000000922',false)$$,'review creates canonical organization');
select is((select count(*)::int from public.organizations where partner_entry_id='test-directory-convergence'),1,'one identity');
select is(public.organization_actor_role((select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant'),'owner','review grants owner');
select is((select public_action_contributions_consent from public.organizations where partner_entry_id='test-directory-convergence'),false,'public action contribution consent defaults off');
select throws_ok($$select public.set_organization_public_action_contributions_consent(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'other',true)$$,
  '42501',null,'outsider cannot enable public action contributions');
select lives_ok($$select public.set_organization_public_action_contributions_consent(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant',true)$$,
  'owner enables public action contributions');
select set_config('cleanmymap.action_creation_provenance','real',true);
create temp table public_contribution_fixture(id uuid primary key, role text);
insert into public.actions(id,created_by_clerk_id,action_date,location_label,status,action_phase,published_at,
  organizer_type,organizer_id,organizer_name,waste_kg,cigarette_butts,volunteers_count)
values
  ('00000000-0000-4000-8000-000000000941','fixture',current_date-2,'Private street address test',
    'approved','post_action_complete',now(),'association',
    (select organizer_ref from public.organizations where partner_entry_id='test-directory-convergence'),
    'Directory association',0,null,null),
  ('00000000-0000-4000-8000-000000000942','fixture',current_date-1,'Private street address test',
    'approved','post_action_complete',now(),'association','unverified-homonym-id',
    'Directory association',2,5,0),
  ('00000000-0000-4000-8000-000000000943','fixture',current_date,'Private street address test',
    'approved','post_action_complete',now(),'company','other-verified-organizer',
    'Another organizer',null,null,null);
insert into public.action_organizations(action_id,organization_id,linked_by_clerk_id)
select '00000000-0000-4000-8000-000000000941',id,'claimant' from public.organizations where partner_entry_id='test-directory-convergence';
insert into public.action_organizations(action_id,organization_id,linked_by_clerk_id)
select '00000000-0000-4000-8000-000000000943',id,'claimant' from public.organizations where partner_entry_id='test-directory-convergence';
insert into public_contribution_fixture values
  ('00000000-0000-4000-8000-000000000941','organizer'),
  ('00000000-0000-4000-8000-000000000943','coorganizer');
select is((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'totals'->>'actionCount')::int,2,
  'projection deduplicates canonical organizer and organization relation and excludes name homonyms');
select is((select item->>'role' from jsonb_array_elements(public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'actions') item
  where item->>'id'='00000000-0000-4000-8000-000000000943'),'coorganizer','canonical organization link is labeled co-organizer');
select is((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'totals'->'wasteKg'->>'value')::numeric,0,
  'known zero waste remains zero');
select is((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'totals'->'wasteKg'->>'known')::int,1,
  'unknown waste is excluded from known coverage');
select is((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'totals'->'cigaretteButts'->>'value')::numeric,5,
  'known cigarette butt total excludes null values');
select is((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'totals'->'participants'->>'value')::numeric,0,
  'declared zero participants remains zero');
select ok((public.public_organization_directory_contribution_page('test-directory-convergence',0,1)->>'hasMore')::boolean,
  'contribution projection exposes stable pagination');
select ok(not ((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'actions'->0) ? 'actor_name')
  and not ((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'actions'->0) ? 'location'),
  'projection excludes actor identity and street-level location');
select lives_ok($$select public.set_organization_public_action_contributions_consent(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant',false)$$,
  'owner revokes public action contributions');
select is((select public_action_contributions_consent from public.organizations where partner_entry_id='test-directory-convergence'),false,'revoked consent is stored');
select is((public.public_organization_directory_contribution_page('test-directory-convergence',0,20)->'totals'->>'actionCount')::int,0,
  'revoked consent suppresses every public action');
select is(public.organization_actor_role((select id from public.organizations where partner_entry_id='test-directory-convergence'),'original'),null,'original submitter has no implicit role');
select throws_ok($$select public.request_organization_directory_claim('test-directory-convergence','other')$$,'23514',null,'managed entry cannot be claimed');
select throws_ok($$select public.update_organization_directory_profile(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'other','Changed',null)$$,'42501',null,'outsider cannot edit');
select is(public.organization_directory_access('test-directory-convergence','other'),null,'outsider cannot open management');
select ok(public.organization_directory_access('test-directory-convergence','claimant') is not null,'owner can open management');
select lives_ok($$select public.update_organization_directory_profile(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant','Changed','https://example.test')$$,'owner edits public fields');
select is((select public_data->>'description' from public.partner_annuaire_entries where id='test-directory-convergence'),'Changed','canonical entry updated');
select throws_ok($$select public.update_organization_directory_profile(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant','Changed','javascript:alert(1)')$$,'22023',null,'unsafe URL denied');
select is((select count(*)::int from public.public_organization_directory_action_ids('test-directory-convergence')),0,'no private actions projected');
create temp table impact_fixture as select jsonb_build_object('actions',3,
  'massDeclaredKg','{"value":12,"known":3,"total":3}'::jsonb,
  'butts','{"value":8,"known":2,"total":3}'::jsonb,
  'participationsCumulative','{"value":4,"known":2,"total":3}'::jsonb,
  'actionDurationMinutes','{"value":120,"known":3,"total":3}'::jsonb) metrics;
select throws_ok($$select public.create_organization_impact_report(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'other','Impact',
  (select metrics from impact_fixture))$$,'42501',null,'outsider cannot create impact');
select throws_ok($$select public.create_organization_impact_report(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant','Impact',
  (select jsonb_set(metrics,'{actions}','2') from impact_fixture))$$,'23514',null,'small aggregate denied');
create temp table impact_report as select public.create_organization_impact_report(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant','Impact',
  (select metrics from impact_fixture)) id;
select is(jsonb_array_length(public.public_environmental_reports_by_entry('test-directory-convergence')),0,'impact private by default');
select lives_ok($$select public.set_organization_environmental_publication(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant',(select id from impact_report),1)$$,'impact explicitly published');
select is(jsonb_array_length(public.public_environmental_reports_by_entry('test-directory-convergence')),1,'published aggregate visible');
update public.partner_annuaire_entries set publication_status='rejected' where id='test-directory-convergence';
select is(public.organization_directory_access('test-directory-convergence','claimant'),null,'withdrawn entry revokes access');
select throws_ok($$select public.update_organization_directory_profile(
  (select id from public.organizations where partner_entry_id='test-directory-convergence'),'claimant','Again',null)$$,'42501',null,'revoked owner cannot edit');
select is(public.public_organization_directory_managed('test-directory-convergence'),false,'withdrawn entry not public');
select ok(not has_function_privilege('anon','public.read_organization_directory_profile(uuid,text)','EXECUTE'),'profile requires server boundary');
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
values ('00000000-0000-4000-8000-000000000923','original-founder-entry','CleanMyMap','association','founder-ref','Contact','email','test@example.test','Test','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values ('test-directory-founder','00000000-0000-4000-8000-000000000923','accepted',now(),'reviewer','{}');
select public.request_organization_directory_claim('test-directory-founder','verified-founder');
select lives_ok($$select public.review_organization_directory_claim(
  (select id from public.organization_directory_claims where entry_id='test-directory-founder'),
  'founder-ref','admin',true,'00000000-0000-4000-8000-000000000924',true)$$,'verified claimant can initialize scenario');
select is(jsonb_array_length(public.public_environmental_reports_by_entry('test-directory-founder')),1,'founder scenario published');
select throws_ok($$select public.initialize_cleanmymap_environmental_report(
  (select id from public.organizations where partner_entry_id='test-directory-founder'),'admin','original-founder-entry')$$,
  '42501',null,'original submitter without ownership cannot initialize');
select * from finish();
rollback;
