-- PURPOSE: reconcile five historical Brigade Verte actions to the existing
--          canonical organizer and record the accepted historical collector defaults.
-- CALLER: migration owner only; the private helper is not an application RPC.
-- AUTHORIZATION_BOUNDARY: function execution is revoked from API roles.
-- IDEMPOTENCY: already-reconciled target rows are accepted; conflicting values abort.
-- ATOMICITY: all target rows are locked and validated before any update; the
--            migration and helper call execute in one PostgreSQL transaction.
-- FAILURE_BEHAVIOR: missing/changed/ambiguous rows raise a check violation.
-- SEARCH_PATH: private helper pins pg_catalog and public.
-- GRANTS: no EXECUTE grants to public, anon, authenticated, or service_role.
-- PRE-APPLICATION REPAIR: the published migration failed on Production because
-- identical valid legacy metadata was repeated; merge equal keys and reject conflicts.

create or replace function private.apply_brigade_verte_action_reconciliation(p_targets jsonb)
returns integer
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_target record;
  v_action public.actions%rowtype;
  v_metadata_text text;
  v_metadata_matches text[];
  v_metadata jsonb;
  v_metadata_line jsonb;
  v_metadata_key text;
  v_metadata_value jsonb;
  v_nonmetadata_notes text;
  v_new_notes text;
  v_updates jsonb := '[]'::jsonb;
  v_target_count integer;
  v_rows_locked integer := 0;
  v_rows_updated integer := 0;
  v_rows_statement integer := 0;
begin
  if jsonb_typeof(p_targets) is distinct from 'array' then
    raise exception 'brigade_verte_reconciliation_invalid_targets'
      using errcode = '22023';
  end if;

  v_target_count := jsonb_array_length(p_targets);
  if v_target_count < 1 or v_target_count > 5 then
    raise exception 'brigade_verte_reconciliation_invalid_target_count'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_targets) as target(action_id uuid)
    where target.action_id is null
  ) or (
    select count(distinct target.action_id)
    from jsonb_to_recordset(p_targets) as target(action_id uuid)
  ) <> v_target_count then
    raise exception 'brigade_verte_reconciliation_duplicate_or_missing_id'
      using errcode = '22023';
  end if;

  -- A stable lock order prevents deadlocks when separate callers overlap.
  for v_target in
    select target.*
    from jsonb_to_recordset(p_targets) as target(
      action_id uuid,
      expected_action_date date,
      expected_volunteers_count integer,
      expected_waste_kg numeric,
      expected_cigarette_butts integer,
      collectors_count integer
    )
    order by target.action_id
  loop
    select action.* into v_action
    from public.actions as action
    where action.id = v_target.action_id
    for update;

    if not found then
      raise exception 'brigade_verte_reconciliation_missing_action:%', v_target.action_id
        using errcode = '23514';
    end if;
    v_rows_locked := v_rows_locked + 1;

    if v_target.expected_action_date is null
      or v_target.expected_volunteers_count is null
      or v_target.expected_cigarette_butts is null
      or v_target.collectors_count is null
      or v_target.collectors_count < 0
      or v_target.collectors_count > v_target.expected_volunteers_count
      or v_action.action_date is distinct from v_target.expected_action_date
      or v_action.status is distinct from 'approved'
      or v_action.action_phase is distinct from 'post_action_complete'
      or v_action.moderation_visibility is distinct from 'visible'
      or v_action.volunteers_count is distinct from v_target.expected_volunteers_count
      or v_action.waste_kg is distinct from v_target.expected_waste_kg
      or v_action.cigarette_butts is distinct from v_target.expected_cigarette_butts
      or (v_action.organizer_type is not null and v_action.organizer_type <> 'association')
      or (v_action.organizer_id is not null and v_action.organizer_id <> 'association-brigade-verte-paris')
      or (v_action.organizer_name is not null and v_action.organizer_name <> 'Brigade Verte Paris')
      or (v_action.collectors_count is not null and v_action.collectors_count <> v_target.collectors_count)
    then
      raise exception 'brigade_verte_reconciliation_conflict:%', v_target.action_id
        using errcode = '23514';
    end if;

    v_metadata := '{}'::jsonb;
    v_metadata_matches := null;
    for v_metadata_matches in
      select regexp_matches(notes_line, '(?m)^\[cmm-meta\]([^\r\n]*)', 'g')
      from (values (coalesce(v_action.notes, ''))) as action_notes(notes_line)
    loop
      v_metadata_text := v_metadata_matches[1];
      begin
        v_metadata_line := v_metadata_text::jsonb;
      exception when others then
        raise exception 'brigade_verte_reconciliation_invalid_metadata:%', v_target.action_id
          using errcode = '23514';
      end;
      if jsonb_typeof(v_metadata_line) is distinct from 'object' then
        raise exception 'brigade_verte_reconciliation_invalid_metadata:%', v_target.action_id
          using errcode = '23514';
      end if;

      -- Legacy notes can contain repeated metadata markers. Merge them only
      -- when every repeated key carries the same value; preserve all unique
      -- keys and reject contradictory metadata before any update is applied.
      for v_metadata_key, v_metadata_value in
        select entry.key, entry.value
        from jsonb_each(v_metadata_line) as entry
      loop
        if v_metadata ? v_metadata_key
          and (v_metadata -> v_metadata_key) is distinct from v_metadata_value
        then
          raise exception 'brigade_verte_reconciliation_metadata_conflict:%', v_target.action_id
            using errcode = '23514';
        end if;
        v_metadata := v_metadata || jsonb_build_object(v_metadata_key, v_metadata_value);
      end loop;
    end loop;

    if (v_metadata ? 'associationName'
        and v_metadata ->> 'associationName' is distinct from 'La Brigade Verte Paris'
        and v_metadata ->> 'associationName' is distinct from 'Brigade Verte Paris')
      or (v_metadata ? 'collectorsCountProvenance'
        and v_metadata ->> 'collectorsCountProvenance' is distinct from 'historical_default_accepted')
    then
      raise exception 'brigade_verte_reconciliation_metadata_conflict:%', v_target.action_id
        using errcode = '23514';
    end if;

    v_metadata := jsonb_set(
      jsonb_set(v_metadata, '{associationName}', to_jsonb('Brigade Verte Paris'::text), true),
      '{collectorsCountProvenance}', to_jsonb('historical_default_accepted'::text), true
    );

    if v_metadata_matches is null then
      v_new_notes := concat_ws(
        E'\n', nullif(v_action.notes, ''), '[cmm-meta]' || v_metadata::text
      );
    else
      v_nonmetadata_notes := regexp_replace(
        v_action.notes,
        '(?m)^\[cmm-meta\][^\r\n]*\r?\n?',
        '',
        'g'
      );
      v_new_notes := concat_ws(
        E'\n', '[cmm-meta]' || v_metadata::text, nullif(v_nonmetadata_notes, '')
      );
    end if;

    v_updates := v_updates || jsonb_build_array(jsonb_build_object(
      'action_id', v_action.id,
      'collectors_count', v_target.collectors_count,
      'notes', v_new_notes
    ));
  end loop;

  if v_rows_locked <> v_target_count then
    raise exception 'brigade_verte_reconciliation_incomplete_lock_set'
      using errcode = '23514';
  end if;

  for v_target in
    select update_row.*
    from jsonb_to_recordset(v_updates) as update_row(
      action_id uuid,
      collectors_count integer,
      notes text
    )
    order by update_row.action_id
  loop
    update public.actions as action
    set organizer_type = 'association',
        organizer_id = 'association-brigade-verte-paris',
        organizer_name = 'Brigade Verte Paris',
        collectors_count = v_target.collectors_count,
        notes = v_target.notes
    where action.id = v_target.action_id
      and (
        action.organizer_type is distinct from 'association'
        or action.organizer_id is distinct from 'association-brigade-verte-paris'
        or action.organizer_name is distinct from 'Brigade Verte Paris'
        or action.collectors_count is distinct from v_target.collectors_count
        or action.notes is distinct from v_target.notes
      );
    get diagnostics v_rows_statement = row_count;
    v_rows_updated := v_rows_updated + v_rows_statement;
  end loop;

  return v_rows_updated;
end;
$$;

revoke all on function private.apply_brigade_verte_action_reconciliation(jsonb)
  from public, anon, authenticated, service_role;
comment on function private.apply_brigade_verte_action_reconciliation(jsonb) is
  'Owner-only transaction helper for the five historical Brigade Verte action reconciliations; not an application RPC.';

do $$
declare
  v_present integer;
begin
  select count(*) into v_present
  from public.actions
  where id = any(array[
    'b1f71234-21e2-4954-8526-f45f238249ae'::uuid,
    '15ee0be8-3747-48c8-9de0-c12b40e79eb9'::uuid,
    'e168fb7a-034c-4b22-9b5f-b138188bf1e2'::uuid,
    'da367653-530f-4554-9e9b-164519336f52'::uuid,
    'f92499c2-aa14-4a51-8b56-c835a7d436f6'::uuid
  ]);

  -- The canonical ephemeral seed intentionally omits production actions.
  -- Zero matches is therefore a no-op; a partial production match is unsafe.
  if v_present = 0 then
    return;
  elsif v_present <> 5 then
    raise exception 'brigade_verte_reconciliation_expected_five_actions_found:%', v_present
      using errcode = '23514';
  end if;

  perform private.apply_brigade_verte_action_reconciliation($mapping$
    [
      {"action_id":"b1f71234-21e2-4954-8526-f45f238249ae","expected_action_date":"2026-02-14","expected_volunteers_count":15,"expected_waste_kg":null,"expected_cigarette_butts":3750,"collectors_count":15},
      {"action_id":"15ee0be8-3747-48c8-9de0-c12b40e79eb9","expected_action_date":"2026-03-06","expected_volunteers_count":10,"expected_waste_kg":null,"expected_cigarette_butts":750,"collectors_count":10},
      {"action_id":"e168fb7a-034c-4b22-9b5f-b138188bf1e2","expected_action_date":"2026-03-21","expected_volunteers_count":20,"expected_waste_kg":20,"expected_cigarette_butts":6250,"collectors_count":20},
      {"action_id":"da367653-530f-4554-9e9b-164519336f52","expected_action_date":"2026-04-11","expected_volunteers_count":10,"expected_waste_kg":null,"expected_cigarette_butts":1875,"collectors_count":10},
      {"action_id":"f92499c2-aa14-4a51-8b56-c835a7d436f6","expected_action_date":"2026-04-22","expected_volunteers_count":10,"expected_waste_kg":20,"expected_cigarette_butts":1250,"collectors_count":10}
    ]
  $mapping$::jsonb);
end;
$$;
