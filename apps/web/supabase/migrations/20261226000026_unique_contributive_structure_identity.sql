create or replace function private.action_collection_canonical_identity(p_action public.actions, p_key text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
  select coalesce(
    'dir:' || e.id,
    'dir:' || nullif(trim(c.directory_entry_id), ''),
    'org:' || nullif(trim(c.organizer_id), ''),
    'action:' || (p_action).id::text || ':' || c.key
  )
  from private.action_collection_identity(p_action, p_key) c
  left join lateral (
    select pae.id
    from public.partner_annuaire_entries pae
    where pae.publication_status = 'accepted'
      and (
        pae.id = nullif(trim(c.directory_entry_id), '')
        or (
          nullif(trim(c.organizer_id), '') is not null
          and pae.public_data->>'organizerDirectoryId' = trim(c.organizer_id)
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
begin
  if p_keys is null or jsonb_typeof(p_keys) <> 'array' or jsonb_array_length(p_keys) > 20 then
    return false;
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_keys) value
    where jsonb_typeof(value) <> 'string'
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
        and coalesce(trim(p_action.organizer_name), '') <> ''
      )
      or exists (
        select 1
        from jsonb_array_elements(coalesce(v_rel->'coorganizers', '[]'::jsonb)) c
        where c->>'structureKey' = k
          and coalesce(trim(c->>'name'), '') <> ''
      )
      or exists (
        select 1
        from jsonb_array_elements(coalesce(v_rel->'partners', '[]'::jsonb)) p
        join public.partner_annuaire_entries e
          on e.id = p->>'directoryEntryId'
         and e.publication_status = 'accepted'
        where p->>'structureKey' = k
          and coalesce(trim(p->>'name'), '') <> ''
          and (
            e.public_data->>'organizerDirectoryId' is null
            or (
              e.public_data->>'organizerDirectoryId' is distinct from p_action.organizer_id::text
              and not exists (
                select 1
                from jsonb_array_elements(coalesce(v_rel->'coorganizers', '[]'::jsonb)) c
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
    from jsonb_array_elements(coalesce(v_rel->'partners', '[]'::jsonb)) p
    where p->>'structureKey' in (select jsonb_array_elements_text(p_keys))
  ) <> (
    select count(*)
    from jsonb_array_elements_text(p_keys) k
    join jsonb_array_elements(coalesce(v_rel->'partners', '[]'::jsonb)) p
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
      role_rank
    from (
      select
        c.key,
        c.name,
        c.role,
        coalesce(e.id, 'action:' || (a).id::text || ':' || c.key) as entry_id,
        coalesce(
          'dir:' || e.id,
          'dir:' || nullif(trim(c.directory_entry_id), ''),
          'org:' || nullif(trim(c.organizer_id), ''),
          'action:' || (a).id::text || ':' || c.key
        ) as canonical_identity,
        case c.role
          when 'organizer' then 1
          when 'coorganizer' then 2
          else 3
        end as role_rank
      from jsonb_array_elements_text(coalesce((a).preparation_data->'organizationalRelations'->'collectionContributorKeys', '[]'::jsonb)) k(value)
      cross join lateral private.action_collection_identity(a, k.value) c
      left join lateral (
        select pae.id
        from public.partner_annuaire_entries pae
        where pae.publication_status = 'accepted'
          and (
            pae.id = nullif(trim(c.directory_entry_id), '')
            or (
              nullif(trim(c.organizer_id), '') is not null
              and pae.public_data->>'organizerDirectoryId' = trim(c.organizer_id)
            )
          )
        order by pae.id asc
        limit 1
      ) e on true
    ) resolved
    order by canonical_identity, role_rank, key
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'key', key,
        'name', name,
        'role', role,
        'entryId', entry_id
      )
      order by role_rank, key
    ),
    '[]'::jsonb
  )
  from selected;
$$;

revoke all on function private.action_collection_canonical_identity(public.actions, text) from public, anon, authenticated;
grant execute on function private.action_collection_canonical_identity(public.actions, text) to service_role;

revoke all on function private.action_collection_keys_valid(public.actions, jsonb) from public, anon, authenticated;
grant execute on function private.action_collection_keys_valid(public.actions, jsonb) to service_role;

revoke all on function private.collection_distribution_structures(public.actions) from public, anon, authenticated;
grant execute on function private.collection_distribution_structures(public.actions) to service_role;
