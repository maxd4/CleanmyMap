begin;

select plan(17);

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"acc-001-sql-setup"}', true);

insert into public.profiles (
  id, display_name, role_label, display_name_mode, handle
)
values
  ('acc-001-sql-pseudo-handle', 'Ancien nom réel', 'benevole', 'pseudo', 'safe_pseudo'),
  ('acc-001-sql-pseudo-empty', 'Autre nom réel', 'benevole', 'pseudo', null),
  ('acc-001-sql-full-name', 'Ada Lovelace', 'benevole', 'full_name', 'ada_lovelace'),
  ('acc-001-sql-legacy-mode', 'Nom historique privé', 'benevole', 'legacy_unknown', 'legacy_handle');

select ok(
  (select reloptions @> array['security_barrier=true']::text[]
   from pg_class where oid = 'public.public_profiles'::regclass),
  'public profile view retains its security barrier'
);
select ok(
  (select reloptions @> array['security_invoker=true']::text[]
   from pg_class where oid = 'public.public_profiles'::regclass),
  'public profile view remains invoker-scoped'
);
select ok(has_table_privilege('anon', 'public.public_profiles', 'SELECT'), 'anon keeps the public view SELECT grant');
select ok(has_table_privilege('authenticated', 'public.public_profiles', 'SELECT'), 'authenticated keeps the public view SELECT grant');
select ok(has_table_privilege('service_role', 'public.public_profiles', 'SELECT'), 'service_role keeps the public view SELECT grant');
select ok(
  (
    position('public.public_profile_display_name(id)' in lower(pg_get_viewdef('public.public_profiles'::regclass, true))) > 0
    or position('public.public_profile_display_name(p.id)' in lower(pg_get_viewdef('public.public_profiles'::regclass, true))) > 0
  ),
  'public profile view delegates label projection to the safe helper'
);
select ok(
  (
    position($needle$coalesce(p.display_name_mode, 'pseudo')$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
    and position($needle$= 'full_name' then p.display_name$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
    and position($needle$btrim(coalesce(p.handle, '')) <> ''$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
    and position($needle$char_length(btrim(p.handle)) between 1 and 30$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
    and position($needle$btrim(p.handle) collate "c" ~$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
    and position($needle$and btrim(p.handle) <> all (array[$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
    and position($needle$else 'membre'$needle$ in lower(pg_get_functiondef('public.public_profile_display_name(text)'::regprocedure))) > 0
  ),
  'helper defaults unset mode to pseudo and exposes full name or a valid handle, otherwise Membre'
);

set local role anon;
select is(
  (select display_name from public.public_profiles where id = 'acc-001-sql-pseudo-handle'),
  'safe_pseudo'::text,
  'anon sees the handle instead of a cached real name in pseudo mode'
);
select is(
  (select display_name from public.public_profiles where id = 'acc-001-sql-pseudo-empty'),
  'Membre'::text,
  'anon sees the generic label when pseudo mode has no handle'
);
select is(
  (select display_name from public.public_profiles where id = 'acc-001-sql-full-name'),
  'Ada Lovelace'::text,
  'explicit full_name mode keeps its selected display name'
);
select is(
  (select display_name from public.public_profiles where id = 'acc-001-sql-legacy-mode'),
  'legacy_handle'::text,
  'unknown historical modes fail closed to a valid handle'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"acc-001-sql-viewer"}', true);
select is(
  (select display_name from public.public_profiles where id = 'acc-001-sql-pseudo-handle'),
  'safe_pseudo'::text,
  'authenticated readers receive the same safe pseudonym projection'
);

reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"acc-001-sql-backfill-check"}', true);

update public.profiles
set display_name = case
  when btrim(coalesce(handle, '')) <> ''
    and char_length(btrim(handle)) between 1 and 30
    and btrim(handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
    and btrim(handle) <> all (array[
      'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
    ]::text[])
    then btrim(handle)
  else 'Membre'
end
where (display_name_mode is null or display_name_mode = 'pseudo')
  and display_name is distinct from case
    when btrim(coalesce(handle, '')) <> ''
      and char_length(btrim(handle)) between 1 and 30
      and btrim(handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
      and btrim(handle) <> all (array[
        'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
      ]::text[])
      then btrim(handle)
    else 'Membre'
  end;

select is(
  (select display_name from public.profiles where id = 'acc-001-sql-pseudo-handle'),
  'safe_pseudo'::text,
  'backfill replaces the stale pseudo cache with its valid handle'
);
select is(
  (select display_name from public.profiles where id = 'acc-001-sql-pseudo-empty'),
  'Membre'::text,
  'backfill replaces the stale pseudo cache with the generic label'
);
select is(
  (select display_name from public.profiles where id = 'acc-001-sql-full-name'),
  'Ada Lovelace'::text,
  'backfill leaves an explicitly selected full name unchanged'
);
with updated as (
    update public.profiles
    set display_name = case
      when btrim(coalesce(handle, '')) <> ''
        and char_length(btrim(handle)) between 1 and 30
        and btrim(handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
        and btrim(handle) <> all (array[
          'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
        ]::text[])
        then btrim(handle)
      else 'Membre'
    end
    where (display_name_mode is null or display_name_mode = 'pseudo')
      and display_name is distinct from case
        when btrim(coalesce(handle, '')) <> ''
          and char_length(btrim(handle)) between 1 and 30
          and btrim(handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
          and btrim(handle) <> all (array[
            'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
          ]::text[])
          then btrim(handle)
        else 'Membre'
      end
    returning id
  )
select is(
  (select count(*)::integer from updated),
  0::integer,
  'backfill replay is idempotent'
);
select is(
  (select display_name from public.profiles where id = 'acc-001-sql-full-name'),
  'Ada Lovelace'::text,
  'idempotent replay still preserves explicit full_name data'
);

select * from finish();
rollback;
