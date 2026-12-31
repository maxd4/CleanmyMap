begin;

select plan(17);

select ok(has_table_privilege('service_role', 'public.app_notifications', 'DELETE'), 'service_role can delete app_notifications');
select ok(has_table_privilege('service_role', 'public.notification_preferences', 'DELETE'), 'service_role can delete notification_preferences');
select ok(has_table_privilege('service_role', 'public.notification_information_mutes', 'DELETE'), 'service_role can delete notification_information_mutes');
select ok(has_table_privilege('service_role', 'public.quiz_srs', 'DELETE'), 'service_role can delete quiz_srs');
select ok(has_table_privilege('service_role', 'public.quiz_type_progress', 'DELETE'), 'service_role can delete quiz_type_progress');
select ok(has_table_privilege('service_role', 'public.progression_profiles', 'DELETE'), 'service_role can delete progression_profiles');
select ok(has_table_privilege('service_role', 'public.progression_events', 'DELETE'), 'service_role can delete progression_events');
select ok(has_table_privilege('service_role', 'public.personal_ai_monthly_budgets', 'DELETE'), 'service_role can delete personal_ai_monthly_budgets');
select ok(has_table_privilege('service_role', 'public.personal_ai_scientific_revisions', 'DELETE'), 'service_role can delete personal_ai_scientific_revisions');
select ok(has_table_privilege('service_role', 'public.personal_ai_link_requests', 'DELETE'), 'service_role can delete personal_ai_link_requests');
select ok(has_table_privilege('service_role', 'public.personal_ai_action_links', 'DELETE'), 'service_role can delete personal_ai_action_links');

select ok(not has_table_privilege('anon', 'public.notification_preferences', 'DELETE'), 'anon cannot delete notification_preferences');
select ok(not has_table_privilege('authenticated', 'public.notification_preferences', 'DELETE'), 'authenticated cannot delete notification_preferences');
select ok(not has_table_privilege('anon', 'public.personal_ai_action_links', 'DELETE'), 'anon cannot delete personal_ai_action_links');
select ok(not has_table_privilege('authenticated', 'public.personal_ai_action_links', 'DELETE'), 'authenticated cannot delete personal_ai_action_links');
select ok(not has_table_privilege('anon', 'public.personal_ai_link_requests', 'DELETE'), 'anon cannot delete personal_ai_link_requests');
select ok(not has_table_privilege('authenticated', 'public.personal_ai_link_requests', 'DELETE'), 'authenticated cannot delete personal_ai_link_requests');

select * from finish();
rollback;
