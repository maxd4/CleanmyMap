-- PURPOSE: enforce unique canonical structure identities in collection_distribution_structures and action_collection_keys_valid.
-- CALLER: internal trigger/RPC helpers and service_role test/server callers.
-- AUTHORIZATION_BOUNDARY: internal private helpers; public RPCs remain service_role-only.
-- IDEMPOTENCY: deterministic canonical identity resolution and deduplication.
-- ATOMICITY: single-statement / PL/pgSQL validation under caller transaction.
-- FAILURE_BEHAVIOR: invalid or duplicate canonical keys fail validation with 22023.
-- SEARCH_PATH: pinned to pg_catalog, public, private, pg_temp on every security definer function.
-- GRANTS: action_collection_contributor_row revoked from all; canonical helpers granted to service_role only.

create or replace function private.action_collection_contributor_row(p_action public.actions, p_key text)
returns table(key text, name text, role text, directory_entry_id text, organizer_id text)
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select
    p_key as key,
    nullif(btrim(p_action.organizer_name), '') as name,
    'organizer'::text as role,
    null::text as directory_entry_id,
    nullif(btrim(p_action.organizer_id::text), '') as organizer_id
  where p_key = '00000000-0000-4000-8000-000000000001'
    and p_action.organizer_type <> 'spontaneous'
  union all
  select
    c->>'structureKey' as key,
    nullif(btrim(c->>'name'), '') as name,
    'coorganizer'::text as role,
    null::text as directory_entry_id,
    nullif(btrim(c->>'organizerId'), '') as organizer_id
  from jsonb_array_elements(
    case
      when jsonb_typeof(p_action.preparation_data #> '{organizationalRelations,coorganizers}') = 'array'
        then p_action.preparation_data #> '{organizationalRelations,coorganizers}'
      else '[]'::jsonb
    end
  ) c
  where p_action.organizer_type <> 'spontaneous'
    and c->>'structureKey' = p_key
  union all
  select
    p->>'structureKey' as key,
    nullif(btrim(p->>'name'), '') as name,
    'partner'::text as role,
    nullif(btrim(p->>'directoryEntryId'), '') as directory_entry_id,
    null::text as organizer_id
  from jsonb_array_elements(
    case
      when jsonb_typeof(p_action.preparation_data #> '{organizationalRelations,partners}') = 'array'
        then p_action.preparation_data #> '{organizationalRelations,partners}'
      else '[]'::jsonb
    end
  ) p
  where p->>'structureKey' = p_key
  limit 1;
$$;

create or replace function private.action_collection_canonical_identity(p_action public.actions, p_key text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
  select coalesce(
    'dir:' || e.id,
    'dir:' || nullif(btrim(c.directory_entry_id), ''),
    'org:' || nullif(btrim(c.organizer_id), ''),
    'action:' || (p_action).id::text || ':' || c.key
  )
  from private.action_collection_contributor_row(p_action, p_key) c
  left join lateral (
    select pae.id
    from public.partner_annuaire_entries pae
    where pae.publication_status = 'accepted'
      and (
        pae.id = nullif(btrim(c.directory_entry_id), '')
        or (
          nullif(btrim(c.organizer_id), '') is not null
          and pae.public_data->>'organizerDirectoryId' = btrim(c.organizer_id)
        )
      )
    order by pae.id asc
    limit 1
  ) e on true
  limit 1;
$$;

create or replace function private.action_collection_keys_valid(p_action public.actions, p_keys jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_rel jsonb := coalesce(p_action.preparation_data->'organizationalRelations', '{}'::jsonb);
  v_coorgs jsonb := case when jsonb_typeof(v_rel->'coorganizers') = 'array' then v_rel->'coorganizers' else '[]'::jsonb end;
  v_partners jsonb := case when jsonb_typeof(v_rel->'partners') = 'array' then v_rel->'partners' else '[]'::jsonb end;
begin
  if p_keys is null or jsonb_typeof(p_keys) <> 'array' or jsonb_array_length(p_keys) > 20 then
    return false;
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_keys) value
    where jsonb_typeof(value) <> 'string'
       or (value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  ) then
    return false;
  end if;
  if jsonb_array_length(p_keys) <> (
    select count(distinct value)
    from jsonb_array_elements_text(p_keys) value
  ) then
    return false;
  end if;
  if exists (
    select 1
    from jsonb_array_elements_text(p_keys) k
    where not (
      (
        k = '00000000-0000-4000-8000-000000000001'
        and p_action.organizer_type <> 'spontaneous'
        and coalesce(btrim(p_action.organizer_name), '') <> ''
      )
      or (
        p_action.organizer_type <> 'spontaneous'
        and exists (
          select 1
          from jsonb_array_elements(v_coorgs) c
          where c->>'structureKey' = k
            and coalesce(btrim(c->>'name'), '') <> ''
        )
      )
      or exists (
        select 1
        from jsonb_array_elements(v_partners) p
        join public.partner_annuaire_entries e
          on e.id = p->>'directoryEntryId'
         and e.publication_status = 'accepted'
        where p->>'structureKey' = k
          and coalesce(btrim(p->>'name'), '') <> ''
          and (
            nullif(e.public_data->>'organizerDirectoryId', '') is null
            or (
              e.public_data->>'organizerDirectoryId' is distinct from p_action.organizer_id::text
              and not exists (
                select 1
                from jsonb_array_elements(v_coorgs) c
                where c->>'organizerId' is not distinct from e.public_data->>'organizerDirectoryId'
              )
            )
          )
      )
    )
  ) then
    return false;
  end if;
  if (
    select count(distinct p->>'directoryEntryId')
    from jsonb_array_elements(v_partners) p
    where p->>'structureKey' in (select jsonb_array_elements_text(p_keys))
  ) <> (
    select count(*)
    from jsonb_array_elements_text(p_keys) k
    join jsonb_array_elements(v_partners) p
      on p->>'structureKey' = k
  ) then
    return false;
  end if;
  if (
    select count(distinct private.action_collection_canonical_identity(p_action, k))
    from jsonb_array_elements_text(p_keys) k
  ) <> jsonb_array_length(p_keys) then
    return false;
  end if;
  return true;
end;
$$;

create or replace function private.collection_distribution_structures(a public.actions)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
  with selected as (
    select distinct on (canonical_identity)
      key,
      name,
      role,
      entry_id,
      org_id,
      role_rank
    from (
      select
        c.key,
        c.name,
        c.role,
        coalesce(e.id, 'action:' || (a).id::text || ':' || c.key) as entry_id,
        o.id as org_id,
        coalesce(
          'dir:' || e.id,
          'dir:' || nullif(btrim(c.directory_entry_id), ''),
          'org:' || nullif(btrim(c.organizer_id), ''),
          'action:' || (a).id::text || ':' || c.key
        ) as canonical_identity,
        case c.role
          when 'organizer' then 1
          when 'coorganizer' then 2
          else 3
        end as role_rank
      from jsonb_array_elements_text(
        case
          when jsonb_typeof((a).preparation_data->'organizationalRelations'->'collectionContributorKeys') = 'array'
            then (a).preparation_data->'organizationalRelations'->'collectionContributorKeys'
          else '[]'::jsonb
        end
      ) k(value)
      join lateral private.action_collection_contributor_row(a, k.value) c on true
      left join lateral (
        select pae.id
        from public.partner_annuaire_entries pae
        where pae.publication_status = 'accepted'
          and (
            pae.id = nullif(btrim(c.directory_entry_id), '')
            or (
              nullif(btrim(c.organizer_id), '') is not null
              and pae.public_data->>'organizerDirectoryId' = btrim(c.organizer_id)
            )
          )
        order by pae.id asc
        limit 1
      ) e on true
      left join public.organizations o
        on o.partner_entry_id = e.id
       and o.disabled_at is null
    ) resolved
    order by canonical_identity, role_rank, key
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'key', key,
        'name', name,
        'role', role,
        'entryId', entry_id,
        'organizationId', org_id
      )
      order by role_rank, key
    ),
    '[]'::jsonb
  )
  from selected;
$$;

revoke all on function private.action_collection_contributor_row(public.actions, text) from public, anon, authenticated, service_role;

revoke all on function private.action_collection_canonical_identity(public.actions, text) from public, anon, authenticated;
grant execute on function private.action_collection_canonical_identity(public.actions, text) to service_role;

revoke all on function private.action_collection_keys_valid(public.actions, jsonb) from public, anon, authenticated;
grant execute on function private.action_collection_keys_valid(public.actions, jsonb) to service_role;

revoke all on function private.collection_distribution_structures(public.actions) from public, anon, authenticated;
grant execute on function private.collection_distribution_structures(public.actions) to service_role;
