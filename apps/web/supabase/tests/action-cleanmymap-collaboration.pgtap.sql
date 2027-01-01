-- Run only against the ephemeral PostgreSQL replay.
begin;
select plan(12);

select ok(has_column('public', 'actions', 'cleanmymap_collaboration_declared'), 'actions store the optional declaration');
select ok(has_column('public', 'actions', 'cleanmymap_collaboration_confirmed_at'), 'actions store moderation confirmation time');
select ok(has_column('public', 'actions', 'cleanmymap_collaboration_confirmed_by_clerk_id'), 'actions store the confirming moderator');
select ok(has_table('public', 'action_cleanmymap_collaboration_audit'), 'collaboration transitions have an audit table');
select ok(not has_table_privilege('authenticated', 'public.action_cleanmymap_collaboration_audit', 'SELECT'), 'authenticated cannot read the private collaboration audit');
select ok(not has_function_privilege('authenticated', 'public.moderate_action_cleanmymap_collaboration(uuid,uuid,text,text,text)', 'EXECUTE'), 'authenticated cannot confirm or revoke collaboration');
select ok(has_function_privilege('service_role', 'public.moderate_action_cleanmymap_collaboration(uuid,uuid,text,text,text)', 'EXECUTE'), 'server moderation can confirm or revoke collaboration');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"collaboration-fixture"}', true);
select set_config('request.jwt.claim.role', 'service_role', true);
select set_config('cleanmymap.action_creation_origin', 'native_cleanmymap', true);
insert into public.actions(id, created_by_clerk_id, organizer_id, organizer_name, organizer_type, action_date, action_phase, status, published_at, location_label, moderation_visibility, access_mode, cleanmymap_collaboration_declared, volunteers_count)
values ('00000000-0000-4000-8000-000000000981', 'creator-981', 'org-981', 'Structure fixture', 'association', '2026-12-30', 'post_action_complete', 'approved', now(), 'Fixture', 'visible', 'public', true, 1);
select is((select creation_origin from public.actions where id='00000000-0000-4000-8000-000000000981'), 'native_cleanmymap', 'server origin is retained for eligibility');
select ok((select confirmed_at is not null and confirmed_by_clerk_id='moderator-1' from public.moderate_action_cleanmymap_collaboration('00000000-0000-4000-8000-000000000981', '00000000-0000-4000-8000-000000000982', 'moderator-1', 'confirm', 'Vérification directe')), 'confirmation returns the active transition result');
select ok((select cleanmymap_collaboration_confirmed_at is not null and cleanmymap_collaboration_confirmed_by_clerk_id='moderator-1' from public.actions where id='00000000-0000-4000-8000-000000000981'), 'moderation stores confirmation actor and timestamp');
select ok((select confirmed_at is null and confirmed_by_clerk_id is null from public.moderate_action_cleanmymap_collaboration('00000000-0000-4000-8000-000000000981', '00000000-0000-4000-8000-000000000983', 'moderator-1', 'revoke', 'Retrait demandé')), 'revocation clears active confirmation');
select is((select count(*)::integer from public.action_cleanmymap_collaboration_audit where action_id='00000000-0000-4000-8000-000000000981'), 2, 'confirmation and revocation are both audited');
select * from finish();
rollback;
