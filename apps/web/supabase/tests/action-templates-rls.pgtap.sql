-- Run only against the ephemeral PostgreSQL replay.
begin;
select plan(17);

select ok((select relrowsecurity from pg_class where oid='public.action_templates'::regclass),'templates enforce RLS');
select ok(has_table_privilege('authenticated','public.action_templates','SELECT'),'authenticated can read through RLS');
select ok(not has_table_privilege('authenticated','public.action_templates','INSERT'),'authenticated cannot write templates directly');
select ok(not has_table_privilege('authenticated','public.action_templates','UPDATE'),'authenticated cannot update templates directly');
select ok(not has_table_privilege('authenticated','public.action_templates','DELETE'),'authenticated cannot delete templates');
select ok(not has_table_privilege('anon','public.action_templates','SELECT'),'anonymous cannot read templates');
select ok(has_table_privilege('service_role','public.action_templates','INSERT'),'server may insert after API authorization');
select ok(has_table_privilege('service_role','public.action_templates','UPDATE'),'server may update after API authorization');
select ok(not has_table_privilege('service_role','public.action_templates','DELETE'),'server cannot hard-delete templates');
select ok(has_function_privilege('authenticated','public.current_actor_can_manage_action_templates(uuid)','EXECUTE'),'authenticated RLS may check the JWT-bound manager scope');
select ok(not has_function_privilege('anon','public.current_actor_can_manage_action_templates(uuid)','EXECUTE'),'anonymous cannot invoke the scope helper');
select ok(not public.current_actor_can_manage_action_templates('00000000-0000-4000-8000-000000000001'),'unknown organization fails closed');
select ok((select confdeltype='n' from pg_constraint where conrelid='public.actions'::regclass and conname='actions_template_id_fkey'),'template deletion sets action reference to NULL');

-- Build two real organizations, then seed one template and one historical child.
insert into public.partner_onboarding_requests(id,submitted_by_user_id,organization_name,organization_type,legal_identity,contact_name,contact_channel,contact_details,motivation,status,creator_state)
values
  ('00000000-0000-4000-8000-000000000901','template-owner-a','Template Alpha','entreprise','template-alpha','Contact A','email','a@example.test','RLS fixture','accepted','accepted'),
  ('00000000-0000-4000-8000-000000000902','template-owner-b','Template Beta','entreprise','template-beta','Contact B','email','b@example.test','RLS fixture','accepted','accepted');
insert into public.partner_annuaire_entries(id,source_request_id,publication_status,reviewed_at,reviewed_by_user_id,public_data)
values
  ('template-alpha-entry','00000000-0000-4000-8000-000000000901','accepted',now(),'reviewer','{}'),
  ('template-beta-entry','00000000-0000-4000-8000-000000000902','accepted',now(),'reviewer','{}');
select public.bootstrap_organization('template-alpha-entry','template-alpha','reviewer','00000000-0000-4000-8000-000000000911');
select public.bootstrap_organization('template-beta-entry','template-beta','reviewer','00000000-0000-4000-8000-000000000912');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-template-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
insert into public.action_templates(id,organization_id,name,configuration,created_by_clerk_id,updated_by_clerk_id)
values ('00000000-0000-4000-8000-000000000921',(select id from public.organizations where partner_entry_id='template-alpha-entry'),'Action Alpha','{"title":"Ramassage"}','template-owner-a','template-owner-a');
insert into public.actions(id,created_by_clerk_id,organizer_id,organizer_type,action_date,action_phase,status,published_at,location_label,moderation_visibility,access_mode,template_id, volunteers_count)
values ('00000000-0000-4000-8000-000000000922','template-owner-a','template-alpha','company','2026-11-20','post_action_complete','approved',now(),'Alpha site','visible','public','00000000-0000-4000-8000-000000000921', 1);
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"template-owner-a"}', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select is((select count(*)::integer from public.action_templates where id='00000000-0000-4000-8000-000000000921'),1,'Alpha owner can read its active template through RLS');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"template-owner-b"}', true);
select is((select count(*)::integer from public.action_templates where id='00000000-0000-4000-8000-000000000921'),0,'Beta owner cannot read Alpha template');
reset role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"action-template-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
update public.action_templates set archived_at=now(),updated_at=now() where id='00000000-0000-4000-8000-000000000921';
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"template-owner-a"}', true);
select is((select count(*)::integer from public.action_templates where id='00000000-0000-4000-8000-000000000921'),0,'archived template is absent from the active RLS projection');
reset role;
select is((select template_id from public.actions where id='00000000-0000-4000-8000-000000000922'),'00000000-0000-4000-8000-000000000921'::uuid,'archiving the template leaves its historical action reference intact');

select * from finish();
rollback;
