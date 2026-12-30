begin;

select plan(18);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    cross join (values ('TRUNCATE'), ('TRIGGER'), ('REFERENCES'), ('MAINTAIN')) as privilege(privilege_name)
    where n.nspname = 'public'
      and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege(client_role.role_name, c.oid, privilege.privilege_name)
  ),
  'browser roles have no structural table privileges in public'
);

select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    where n.nspname = 'public'
      and c.relkind = 'S'
      and has_sequence_privilege(client_role.role_name, c.oid, 'UPDATE')
  ),
  'browser roles cannot set public sequence values'
);

select ok(
  not exists (
    select 1
    from unnest(array[
      'action_participants',
      'action_school_collective_recognitions',
      'admin_operations_audit',
      'checklist_progress',
      'codex_usage_weekly_snapshots',
      'community_bug_reports',
      'community_message_quota_daily',
      'community_message_quota_events',
      'contact_requests',
      'environmental_impact_snapshots',
      'funnel_events',
      'governance_monthly_reports',
      'partner_onboarding_requests',
      'promotion_requests',
      'public_surface_snapshots',
      'quiz_pedagogical_metrics',
      'runbook_checks',
      'service_email_events',
      'service_email_quota_reservations',
      'supabase_storage_usage_snapshots',
      'training_examples',
      'xp_audit'
    ]) as server_table(table_name)
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    where has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'SELECT')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'INSERT')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'UPDATE')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'DELETE')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'TRUNCATE')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'REFERENCES')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'TRIGGER')
       or has_table_privilege(client_role.role_name, format('public.%I', server_table.table_name), 'MAINTAIN')
  ),
  'server-only relations have no direct browser grants'
);
select ok(
  not exists (
    select 1
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    cross join unnest(array[
      'action_participants',
      'action_school_collective_recognitions',
      'admin_operations_audit',
      'checklist_progress',
      'codex_usage_weekly_snapshots',
      'community_bug_reports',
      'community_message_quota_daily',
      'community_message_quota_events',
      'contact_requests',
      'environmental_impact_snapshots',
      'funnel_events',
      'governance_monthly_reports',
      'partner_onboarding_requests',
      'promotion_requests',
      'public_surface_snapshots',
      'quiz_pedagogical_metrics',
      'runbook_checks',
      'service_email_events',
      'service_email_quota_reservations',
      'supabase_storage_usage_snapshots',
      'training_examples',
      'xp_audit'
    ]) as server_table(table_name)
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('REFERENCES')) as privilege(privilege_name)
    where n.nspname = 'public'
      and c.relname = server_table.table_name
      and has_column_privilege(client_role.role_name, c.oid, a.attnum, privilege.privilege_name)
  ),
  'server-only relations have no browser column-level grants'
);

select ok(
  not has_table_privilege('anon', 'public.signalement_media', 'SELECT')
  and not has_table_privilege('authenticated', 'public.signalement_media', 'INSERT')
  and not has_table_privilege('authenticated', 'public.signalement_media', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.signalement_media', 'DELETE')
  and has_table_privilege('authenticated', 'public.signalement_media', 'SELECT'),
  'signalement media remains owner-read only'
);

select ok(
  not has_table_privilege('anon', 'public.user_visited_places', 'SELECT')
  and not has_table_privilege('authenticated', 'public.user_visited_places', 'INSERT')
  and not has_table_privilege('authenticated', 'public.user_visited_places', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.user_visited_places', 'DELETE')
  and has_table_privilege('authenticated', 'public.user_visited_places', 'SELECT'),
  'visited places remains authenticated owner-read only'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.territorial_legend_fact_revision_state'::regclass),
  'territorial revision state has RLS enabled'
);
select ok(
  not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'territorial_legend_fact_revision_state'
  ),
  'internal revision state has no artificial client policy'
);
select ok(
  not has_table_privilege('anon', 'public.territorial_legend_fact_revision_state', 'SELECT')
  and not has_table_privilege('anon', 'public.territorial_legend_fact_revision_state', 'UPDATE')
  and not has_table_privilege('authenticated', 'public.territorial_legend_fact_revision_state', 'SELECT')
  and not has_table_privilege('authenticated', 'public.territorial_legend_fact_revision_state', 'UPDATE')
  and has_table_privilege('service_role', 'public.territorial_legend_fact_revision_state', 'UPDATE')
  and (select rolbypassrls from pg_roles where rolname = 'service_role'),
  'revision state remains inaccessible to clients and writable by service_role'
);

select ok(
  not exists (
    select 1
    from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    where pg_get_userbyid(d.defaclrole) = 'postgres'
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype in ('r', 'S', 'f')
      and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
  ),
  'public schema defaults for postgres grant nothing to browser roles'
);
select ok(
  not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner))) a
    where n.nspname = 'public'
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ),
  'public-schema functions have no inherited PUBLIC EXECUTE grant'
);
select ok(
  not exists (
    select 1
    from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    where pg_get_userbyid(d.defaclrole) = 'postgres'
      and d.defaclobjtype = 'f'
      and d.defaclnamespace = 0
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ),
  'new postgres-created functions do not inherit PUBLIC EXECUTE'
);
select ok(
  exists (
    select 1 from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    where pg_get_userbyid(d.defaclrole) = 'postgres'
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'r'
      and a.grantee = 'service_role'::regrole
      and a.privilege_type = 'SELECT'
  ),
  'service_role retains explicit public table defaults for postgres-created objects'
);
select ok(
  exists (
    select 1 from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    where pg_get_userbyid(d.defaclrole) = 'postgres'
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'S'
      and a.grantee = 'service_role'::regrole
      and a.privilege_type = 'USAGE'
  ),
  'service_role retains explicit public sequence defaults for postgres-created objects'
);
select ok(
  exists (
    select 1 from pg_default_acl d
    cross join lateral aclexplode(d.defaclacl) a
    where pg_get_userbyid(d.defaclrole) = 'postgres'
      and d.defaclnamespace = 'public'::regnamespace
      and d.defaclobjtype = 'f'
      and a.grantee = 'service_role'::regrole
      and a.privilege_type = 'EXECUTE'
  ),
  'service_role retains explicit public function defaults for postgres-created objects'
);
select ok(
  not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as client_role(role_name)
    where n.nspname = 'public'
      and c.relkind = 'm'
      and has_table_privilege(client_role.role_name, c.oid, 'SELECT')
  ),
  'public materialized views are not directly readable by browser roles'
);
select ok(
  not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'v'
      and not coalesce(c.reloptions @> array['security_invoker=true'], false)
  ),
  'all public views execute with caller privileges'
);

select ok(
  (select count(*) = 5 and bool_and(
    prosecdef
    and coalesce(proconfig::text, '') like '%search_path=%'
    and has_function_privilege('anon', oid, 'EXECUTE')
    and has_function_privilege('authenticated', oid, 'EXECUTE')
  )
   from pg_proc
   where pronamespace = 'public'::regnamespace
     and prosecdef
     and proname = any(array[
       'actions_map_feed',
       'action_pollution_score_references_v2',
       'action_collection_reference_averages_v1',
       'action_collection_reference_averages_v2',
       'action_collection_context_reference_averages_v1'
     ])),
  'the five public map/statistics SECURITY DEFINER RPCs retain fixed search paths and intentional client grants'
);

select * from finish();
rollback;
