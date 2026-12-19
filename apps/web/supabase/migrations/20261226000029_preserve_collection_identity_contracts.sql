-- PURPOSE: preserve the 00009 validation boundary and 00026 canonical distribution identities.
-- CALLER: internal triggers and service-only public RPCs.
-- AUTHORIZATION_BOUNDARY: private helpers retain owner-only execution.
-- IDEMPOTENCY: deterministic identity selection; no stored contribution is rewritten.
-- ATOMICITY: function replacements execute in the migration transaction.
-- FAILURE_BEHAVIOR: malformed keys are rejected without changing action data.
-- SEARCH_PATH: security definer functions pin trusted schemas.
-- GRANTS: internal helpers are not directly executable by API roles.

create or replace function private.action_collection_keys_valid(p_action public.actions, p_keys jsonb)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public, private, pg_temp as $$
declare
  v_rel jsonb := coalesce(p_action.preparation_data->'organizationalRelations', '{}'::jsonb);
  v_coorgs jsonb := case when jsonb_typeof(v_rel->'coorganizers') = 'array' then v_rel->'coorganizers' else '[]'::jsonb end;
  v_partners jsonb := case when jsonb_typeof(v_rel->'partners') = 'array' then v_rel->'partners' else '[]'::jsonb end;
  v_key text;
  v_partner jsonb;
  v_seen text[] := '{}';
begin
  if jsonb_typeof(p_keys) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_keys) > 20 then return false; end if;
  for v_key in select jsonb_array_elements_text(p_keys) loop
    if v_key is null or v_key = any(v_seen)
      or v_key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      then return false; end if;
    v_seen := array_append(v_seen, v_key);
    if p_action.organizer_type <> 'spontaneous'
      and v_key = '00000000-0000-4000-8000-000000000001'
      and nullif(btrim(p_action.organizer_name), '') is not null then continue; end if;
    if p_action.organizer_type <> 'spontaneous' and exists (
      select 1 from jsonb_array_elements(v_coorgs) c
      where c->>'structureKey' = v_key and nullif(btrim(c->>'name'), '') is not null
    ) then continue; end if;
    select p into v_partner from jsonb_array_elements(v_partners) p
      where p->>'structureKey' = v_key and nullif(p->>'directoryEntryId', '') is not null limit 1;
    if found and exists (
      select 1 from public.partner_annuaire_entries e
      where e.id = v_partner->>'directoryEntryId' and e.publication_status = 'accepted'
        and (nullif(e.public_data->>'organizerDirectoryId', '') is null or (
          e.public_data->>'organizerDirectoryId' is distinct from p_action.organizer_id::text
          and not exists (select 1 from jsonb_array_elements(v_coorgs) c
            where c->>'organizerId' = e.public_data->>'organizerDirectoryId')
        ))
    ) then
      if exists (select 1 from jsonb_array_elements(v_partners) p
        where p->>'directoryEntryId' = v_partner->>'directoryEntryId'
          and p->>'structureKey' <> v_key) then return false; end if;
      continue;
    end if;
    return false;
  end loop;
  if (select count(distinct private.action_collection_canonical_identity(p_action, k))
      from jsonb_array_elements_text(p_keys) k) <> jsonb_array_length(p_keys) then return false; end if;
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


revoke all on function private.action_collection_keys_valid(public.actions, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.collection_distribution_structures(public.actions) from public, anon, authenticated, service_role;
revoke all on function private.action_collection_canonical_identity(public.actions, text) from public, anon, authenticated, service_role;
