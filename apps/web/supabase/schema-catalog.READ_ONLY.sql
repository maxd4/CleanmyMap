-- Read-only SQL catalog query (NOT a migration).
-- Authorized ephemeral replay or linked read-only inspection only.
-- Keep exports in artifacts/sql-catalog/; never export business rows, sequence values, or function bodies.
WITH requested_relations AS (
  SELECT schema_name, relation_name, requested_kind
  FROM jsonb_to_recordset('[]'::jsonb) AS targets(schema_name text, relation_name text, requested_kind text)
), requested_functions AS (
  SELECT schema_name, function_name
  FROM jsonb_to_recordset('[]'::jsonb) AS targets(schema_name text, function_name text)
), application_schemas AS (
  SELECT n.oid, n.nspname, n.nspowner, n.nspacl
  FROM pg_namespace n
  WHERE n.nspname IN ('public', 'private', 'storage')
    AND (
      EXISTS (SELECT 1 FROM requested_relations r WHERE r.schema_name = n.nspname)
      OR EXISTS (SELECT 1 FROM requested_functions f WHERE f.schema_name = n.nspname)
    )
), relations AS (
  SELECT c.*, n.nspname FROM pg_class c JOIN application_schemas n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    AND EXISTS (
      SELECT 1 FROM requested_relations target
      WHERE target.schema_name = n.nspname
        AND target.relation_name = c.relname
        AND (target.requested_kind = 'table' AND c.relkind IN ('r', 'p', 'f')
          OR target.requested_kind = 'view' AND c.relkind IN ('v', 'm'))
    )
), functions AS (
  SELECT p.*, n.nspname FROM pg_proc p JOIN application_schemas n ON n.oid = p.pronamespace
  WHERE p.prokind IN ('f', 'p', 'w', 'a')
    AND EXISTS (
      SELECT 1 FROM requested_functions target
      WHERE target.schema_name = n.nspname AND target.function_name = p.proname
    )
), referenced_types AS (
  SELECT a.atttypid AS type_oid
  FROM relations r JOIN pg_attribute a ON a.attrelid = r.oid
  WHERE a.attnum > 0 AND NOT a.attisdropped AND r.relkind <> 'S'
  UNION
  SELECT unnest(COALESCE(f.proallargtypes, f.proargtypes::oid[]))
  FROM functions f
  UNION
  SELECT f.prorettype FROM functions f
), objects AS (
  SELECT 'schema' AS kind, format('%I', s.nspname) AS identity,
    jsonb_build_object('owner', pg_get_userbyid(s.nspowner)) AS metadata
  FROM application_schemas s
  UNION ALL
  SELECT 'schema_acl', format('%I', s.nspname),
    jsonb_build_object('grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'grantor', pg_get_userbyid(a.grantor), 'privilege', a.privilege_type, 'grantable', a.is_grantable)
  FROM application_schemas s CROSS JOIN LATERAL aclexplode(coalesce(s.nspacl, acldefault('n'::"char", s.nspowner))) a
  UNION ALL
  SELECT 'type', format('%I.%I', n.nspname, t.typname),
    jsonb_build_object('kind', t.typtype, 'owner', pg_get_userbyid(t.typowner),
      'enum_labels', CASE WHEN t.typtype = 'e' THEN (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid) ELSE NULL END)
  FROM pg_type t JOIN application_schemas n ON n.oid = t.typnamespace
  WHERE t.oid IN (SELECT type_oid FROM referenced_types)
    AND t.typtype IN ('e', 'c', 'd', 'r', 'm') AND t.typname NOT LIKE '\_%'
  UNION ALL
  SELECT 'relation', format('%I.%I', r.nspname, r.relname),
    jsonb_build_object('kind', r.relkind, 'owner', pg_get_userbyid(r.relowner),
      'rls', r.relrowsecurity, 'force_rls', r.relforcerowsecurity)
  FROM relations r
  UNION ALL
  SELECT 'sequence', format('%I.%I', r.nspname, r.relname),
    jsonb_build_object('owner', pg_get_userbyid(r.relowner), 'data_type', format_type(seq.seqtypid, null),
      'increment', seq.seqincrement, 'cycle', seq.seqcycle)
  FROM relations r JOIN pg_sequence seq ON seq.seqrelid = r.oid WHERE r.relkind = 'S'
  UNION ALL
  SELECT 'inheritance', format('%I.%I->%I.%I', np.nspname, p.relname, nc.nspname, c.relname),
    jsonb_build_object('seqno', i.inhseqno)
  FROM pg_inherits i
  JOIN pg_class c ON c.oid = i.inhrelid JOIN application_schemas nc ON nc.oid = c.relnamespace
  JOIN pg_class p ON p.oid = i.inhparent JOIN pg_namespace np ON np.oid = p.relnamespace
  UNION ALL
  SELECT 'column', format('%I.%I.%I', r.nspname, r.relname, a.attname),
    jsonb_build_object('position', a.attnum, 'type', format_type(a.atttypid, a.atttypmod),
      'not_null', a.attnotnull, 'default', pg_get_expr(d.adbin, d.adrelid),
      'identity', a.attidentity, 'generated', a.attgenerated)
  FROM relations r JOIN pg_attribute a ON a.attrelid = r.oid
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE a.attnum > 0 AND NOT a.attisdropped AND r.relkind <> 'S'
  UNION ALL
  SELECT 'column_acl', format('%I.%I.%I', r.nspname, r.relname, a.attname),
    jsonb_build_object('grantee', CASE WHEN acl.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(acl.grantee) END,
      'grantor', pg_get_userbyid(acl.grantor), 'privilege', acl.privilege_type, 'grantable', acl.is_grantable)
  FROM relations r JOIN pg_attribute a ON a.attrelid = r.oid
  CROSS JOIN LATERAL aclexplode(a.attacl) acl
  WHERE a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
  UNION ALL
  SELECT 'constraint', format('%I.%I.%I', r.nspname, r.relname, c.conname),
    jsonb_build_object('type', c.contype, 'validated', c.convalidated,
      'definition', pg_get_constraintdef(c.oid, true))
  FROM relations r JOIN pg_constraint c ON c.conrelid = r.oid
  UNION ALL
  SELECT 'index', format('%I.%I', r.nspname, i.relname),
    jsonb_build_object('relation', format('%I.%I', r.nspname, r.relname),
      'valid', x.indisvalid, 'unique', x.indisunique, 'definition', pg_get_indexdef(i.oid))
  FROM relations r JOIN pg_index x ON x.indrelid = r.oid JOIN pg_class i ON i.oid = x.indexrelid
  UNION ALL
  SELECT 'policy', format('%I.%I.%I', p.schemaname, p.tablename, p.policyname),
    jsonb_build_object('command', p.cmd, 'permissive', p.permissive,
      'roles', p.roles, 'using', p.qual, 'with_check', p.with_check)
  FROM pg_policies p
  WHERE EXISTS (
    SELECT 1 FROM requested_relations target
    WHERE target.schema_name = p.schemaname AND target.relation_name = p.tablename
  )
  UNION ALL
  SELECT 'relation_acl', format('%I.%I', r.nspname, r.relname),
    jsonb_build_object('grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'grantor', pg_get_userbyid(a.grantor), 'privilege', a.privilege_type, 'grantable', a.is_grantable)
  FROM relations r CROSS JOIN LATERAL aclexplode(coalesce(r.relacl, acldefault(CASE WHEN r.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, r.relowner))) a
  UNION ALL
  SELECT 'function', format('%I.%I(%s)', f.nspname, f.proname, pg_get_function_identity_arguments(f.oid)),
    jsonb_build_object('kind', f.prokind, 'arguments', pg_get_function_arguments(f.oid),
      'return', pg_get_function_result(f.oid), 'owner', pg_get_userbyid(f.proowner),
      'security_mode', CASE WHEN f.prosecdef THEN 'DEFINER' ELSE 'INVOKER' END,
      'search_path', COALESCE((SELECT setting FROM unnest(f.proconfig) setting WHERE setting LIKE 'search_path=%'), 'CALLER_DEFAULT'),
      'volatility', f.provolatile)
  FROM functions f
  UNION ALL
  SELECT 'function_acl', format('%I.%I(%s)', f.nspname, f.proname, pg_get_function_identity_arguments(f.oid)),
    jsonb_build_object('grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'grantor', pg_get_userbyid(a.grantor), 'privilege', a.privilege_type, 'grantable', a.is_grantable)
  FROM functions f CROSS JOIN LATERAL aclexplode(coalesce(f.proacl, acldefault('f'::"char", f.proowner))) a
  UNION ALL
  SELECT 'trigger', format('%I.%I.%I', r.nspname, r.relname, t.tgname),
    jsonb_build_object('enabled', t.tgenabled, 'definition', pg_get_triggerdef(t.oid, true))
  FROM relations r JOIN pg_trigger t ON t.tgrelid = r.oid WHERE NOT t.tgisinternal
  UNION ALL
  SELECT 'effective_schema_privilege', format('%I', n.nspname),
    jsonb_build_object('role', role.rolname, 'usage', has_schema_privilege(role.oid, n.oid, 'USAGE'),
      'create', has_schema_privilege(role.oid, n.oid, 'CREATE'))
  FROM application_schemas n CROSS JOIN pg_roles role
  WHERE role.rolname IN ('anon', 'authenticated', 'service_role', current_user)
  UNION ALL
  SELECT 'effective_relation_privilege', format('%I.%I', r.nspname, r.relname),
    jsonb_build_object('role', role.rolname,
      'select', has_table_privilege(role.oid, r.oid, 'SELECT'),
      'insert', has_table_privilege(role.oid, r.oid, 'INSERT'),
      'update', has_table_privilege(role.oid, r.oid, 'UPDATE'),
      'delete', has_table_privilege(role.oid, r.oid, 'DELETE'),
      'references', has_table_privilege(role.oid, r.oid, 'REFERENCES'),
      'trigger', has_table_privilege(role.oid, r.oid, 'TRIGGER'))
  FROM relations r CROSS JOIN pg_roles role
  WHERE r.relkind <> 'S' AND role.rolname IN ('anon', 'authenticated', 'service_role', current_user)
  UNION ALL
  SELECT 'effective_column_privilege', format('%I.%I.%I', r.nspname, r.relname, a.attname),
    jsonb_build_object('role', role.rolname,
      'select', has_column_privilege(role.oid, r.oid, a.attnum, 'SELECT'),
      'insert', has_column_privilege(role.oid, r.oid, a.attnum, 'INSERT'),
      'update', has_column_privilege(role.oid, r.oid, a.attnum, 'UPDATE'),
      'references', has_column_privilege(role.oid, r.oid, a.attnum, 'REFERENCES'))
  FROM relations r JOIN pg_attribute a ON a.attrelid = r.oid CROSS JOIN pg_roles role
  WHERE a.attnum > 0 AND NOT a.attisdropped AND role.rolname IN ('anon', 'authenticated', 'service_role', current_user)
  UNION ALL
  SELECT 'effective_function_privilege', format('%I.%I(%s)', f.nspname, f.proname, pg_get_function_identity_arguments(f.oid)),
    jsonb_build_object('role', role.rolname, 'execute', has_function_privilege(role.oid, f.oid, 'EXECUTE'))
  FROM functions f CROSS JOIN pg_roles role
  WHERE role.rolname IN ('anon', 'authenticated', 'service_role', current_user)
  UNION ALL
  SELECT 'applied_migration', version, jsonb_build_object('state', 'OBSERVED_APPLIED')
  FROM supabase_migrations.schema_migrations
  WHERE version ~ '^[0-9]{14}$'
)
SELECT kind, identity, metadata FROM objects ORDER BY kind, identity, metadata::text;
