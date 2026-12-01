-- PURPOSE: collapse the repeated Brigade Verte metadata markers left by the
--          original migration while preserving every non-conflicting key.
-- CALLER: migration owner only; this helper is not an application RPC.
-- AUTHORIZATION_BOUNDARY: callers must provide exactly five already-linked
--                         Brigade Verte action rows; API roles cannot execute.
-- IDEMPOTENCY: canonical notes are left byte-for-byte unchanged on replay.
-- ATOMICITY: all input rows are validated and locked before note updates.
-- FAILURE_BEHAVIOR: invalid JSON, conflicting metadata, or changed action
--                   ownership aborts the transaction without partial updates.
-- SEARCH_PATH: fixed to pg_catalog and public.
-- GRANTS: no EXECUTE grants to public, anon, authenticated, or service_role.

create or replace function private.normalize_brigade_verte_action_metadata(p_action_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_action public.actions%rowtype;
  v_action_id uuid;
  v_marker text[];
  v_metadata jsonb;
  v_metadata_line jsonb;
  v_key text;
  v_value jsonb;
  v_marker_count integer;
  v_targets integer;
  v_found integer := 0;
  v_updates jsonb := '[]'::jsonb;
  v_clean_notes text;
  v_new_notes text;
  v_updated integer := 0;
  v_rows integer;
begin
  if p_action_ids is null
    or cardinality(p_action_ids) <> 5
    or (select count(distinct action_id) from unnest(p_action_ids) as ids(action_id)) <> 5
  then
    raise exception 'brigade_verte_metadata_invalid_target_set' using errcode = '22023';
  end if;

  select count(*) into v_targets
  from public.actions
  where id = any(p_action_ids);

  if v_targets = 0 then
    return 0;
  elsif v_targets <> 5 then
    raise exception 'brigade_verte_metadata_expected_five_actions_found:%', v_targets
      using errcode = '23514';
  end if;

  for v_action_id in select distinct id from unnest(p_action_ids) as ids(id) order by id
  loop
    select action.* into v_action
    from public.actions as action
    where action.id = v_action_id
    for update;

    if not found
      or v_action.organizer_type is distinct from 'association'
      or v_action.organizer_id is distinct from 'association-brigade-verte-paris'
      or v_action.organizer_name is distinct from 'Brigade Verte Paris'
      or v_action.collectors_count is null
      or v_action.collectors_count < 0
      or v_action.collectors_count > coalesce(v_action.volunteers_count, -1)
    then
      raise exception 'brigade_verte_metadata_action_state_changed:%', v_action_id
        using errcode = '23514';
    end if;

    v_metadata := '{}'::jsonb;
    v_marker_count := 0;
    for v_marker in
      select regexp_matches(coalesce(v_action.notes, ''), '(?m)^\[cmm-meta\]([^\r\n]*)', 'g')
    loop
      v_marker_count := v_marker_count + 1;
      begin
        v_metadata_line := v_marker[1]::jsonb;
      exception when others then
        raise exception 'brigade_verte_metadata_invalid_json:%', v_action_id
          using errcode = '23514';
      end;
      if jsonb_typeof(v_metadata_line) is distinct from 'object' then
        raise exception 'brigade_verte_metadata_invalid_json:%', v_action_id
          using errcode = '23514';
      end if;

      for v_key, v_value in select entry.key, entry.value from jsonb_each(v_metadata_line) as entry
      loop
        if v_metadata ? v_key and (v_metadata -> v_key) is distinct from v_value then
          if v_key <> 'associationName'
            or coalesce(v_metadata ->> v_key = any(array[
              'La Brigade Verte Paris', 'Brigade Verte Paris'
            ]), false) is false
            or coalesce(v_value #>> '{}' = any(array[
              'La Brigade Verte Paris', 'Brigade Verte Paris'
            ]), false) is false
          then
            raise exception 'brigade_verte_metadata_conflict:%:%', v_action_id, v_key
              using errcode = '23514';
          end if;
        else
          v_metadata := v_metadata || jsonb_build_object(v_key, v_value);
        end if;
      end loop;
    end loop;

    if v_marker_count = 0 then
      raise exception 'brigade_verte_metadata_missing_marker:%', v_action_id
        using errcode = '23514';
    end if;

    v_metadata := jsonb_set(
      jsonb_set(v_metadata, '{associationName}', to_jsonb('Brigade Verte Paris'::text), true),
      '{collectorsCountProvenance}', to_jsonb('historical_default_accepted'::text), true
    );
    v_clean_notes := regexp_replace(
      coalesce(v_action.notes, ''), '(?m)^\[cmm-meta\][^\r\n]*\r?\n?', '', 'g'
    );
    v_new_notes := concat_ws(E'\n', '[cmm-meta]' || v_metadata::text, nullif(v_clean_notes, ''));
    v_updates := v_updates || jsonb_build_array(jsonb_build_object(
      'action_id', v_action_id, 'notes', v_new_notes
    ));
    v_found := v_found + 1;
  end loop;

  if v_found <> 5 then
    raise exception 'brigade_verte_metadata_incomplete_validation' using errcode = '23514';
  end if;

  for v_action in
    select action.*
    from public.actions as action
    join jsonb_to_recordset(v_updates) as update_row(action_id uuid, notes text)
      on update_row.action_id = action.id
    order by action.id
  loop
    update public.actions as action
    set notes = update_row.notes
    from jsonb_to_recordset(v_updates) as update_row(action_id uuid, notes text)
    where action.id = v_action.id
      and action.id = update_row.action_id
      and action.notes is distinct from update_row.notes;
    get diagnostics v_rows = row_count;
    v_updated := v_updated + v_rows;
  end loop;

  return v_updated;
end;
$$;

revoke all on function private.normalize_brigade_verte_action_metadata(uuid[])
  from public, anon, authenticated, service_role;

do $$
declare
  v_updated integer;
begin
  v_updated := private.normalize_brigade_verte_action_metadata(array[
    'b1f71234-21e2-4954-8526-f45f238249ae'::uuid,
    '15ee0be8-3747-48c8-9de0-c12b40e79eb9'::uuid,
    'e168fb7a-034c-4b22-9b5f-b138188bf1e2'::uuid,
    'da367653-530f-4554-9e9b-164519336f52'::uuid,
    'f92499c2-aa14-4a51-8b56-c835a7d436f6'::uuid
  ]);
  if v_updated < 0 or v_updated > 5 then
    raise exception 'brigade_verte_metadata_unexpected_update_count:%', v_updated
      using errcode = '23514';
  end if;
end;
$$;
