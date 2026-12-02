-- PURPOSE: keep demographic categories on the canonical private attendance entries and distinguish forecast defaults from organizer-entered categories.
-- CALLER: authorized action managers through the existing private attendance registry API and service_role RPCs.
-- AUTHORIZATION_BOUNDARY: the HTTP route checks action management; browser roles retain no table or RPC access.
-- IDEMPOTENCY: individual categories reuse entry request audit; grouped updates use one action-scoped audit request and reject changed retries.
-- ATOMICITY: a grouped category assignment, all revisions, and one before/after batch audit commit together.
-- FAILURE_BEHAVIOR: invalid categories, missing entries, or stale revisions roll back the entire operation.
-- SEARCH_PATH: SECURITY DEFINER RPCs pin search_path to pg_catalog, public.
-- GRANTS: only service_role can call mutation RPCs; trigger helpers are not directly executable by browser roles.

alter table public.action_attendance_entries
  add column demographic_category text,
  add column demographic_category_source text
    check (demographic_category_source is null or demographic_category_source in ('forecast_default', 'organizer'));

create or replace function public.default_action_attendance_demographic_category()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.provenance = 'planned_slot' and new.demographic_category is null then
    new.demographic_category := 'adult';
    new.demographic_category_source := 'forecast_default';
  end if;
  return new;
end;
$$;

create trigger action_attendance_demographic_default
before insert on public.action_attendance_entries
for each row execute function public.default_action_attendance_demographic_category();
revoke all on function public.default_action_attendance_demographic_category() from public, anon, authenticated, service_role;

alter table public.action_attendance_entry_audit alter column entry_id drop not null;
alter table public.action_attendance_entry_audit drop constraint action_attendance_entry_audit_operation_check;
alter table public.action_attendance_entry_audit add constraint action_attendance_entry_audit_operation_check
  check (operation in ('add', 'rename', 'delete', 'link', 'mark', 'planned_slots_sync', 'structure_assign', 'category_set', 'category_set_many'));

create or replace function public.mutate_action_attendance_entry(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_operation text,
  p_entry_id uuid,
  p_expected_revision integer,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb;
  v_result jsonb;
  v_start_at timestamptz;
  v_label text;
  v_clerk text;
  v_existing_actor text;
  v_existing_operation text;
  v_category text;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id) = '' or p_request_id is null then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  select a.event_start_at into v_start_at from public.actions a where a.id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;

  select after_value, actor_id, operation into v_result, v_existing_actor, v_existing_operation
    from public.action_attendance_entry_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> p_operation then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_result;
  end if;

  if p_operation = 'add' then
    v_label := btrim(regexp_replace(normalize(coalesce(p_payload->>'display_label', ''), NFC), '[[:space:]]+', ' ', 'g'));
    v_clerk := nullif(btrim(p_payload->>'clerk_user_id'), '');
    if coalesce(p_payload->>'attendance_status', 'unknown') not in ('unknown', 'present') then
      raise exception 'input_invalid' using errcode = '22023';
    end if;
    if p_payload->>'attendance_status' = 'present' and (v_start_at is null or now() < v_start_at) then
      raise exception 'attendance_before_start' using errcode = 'P0001';
    end if;
    if length(v_label) not between 1 and 160 then raise exception 'input_invalid' using errcode = '22023'; end if;
    if v_clerk is not null then
      select * into v_entry from public.action_attendance_entries
       where action_id = p_action_id and clerk_user_id = v_clerk for update;
      if found then
        if v_entry.deleted_at is null then raise exception 'entry_already_linked' using errcode = '23505'; end if;
        v_before := to_jsonb(v_entry);
        update public.action_attendance_entries set display_label = v_label, provenance = 'organizer_link',
          attendance_status = 'unknown', observed_at = null, deleted_at = null, deleted_by = null,
          revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
         where id = v_entry.id returning * into v_entry;
      else
        insert into public.action_attendance_entries(action_id, display_label, clerk_user_id, provenance, attendance_status, observed_at, created_by, updated_by)
        values (p_action_id, v_label, v_clerk, 'organizer_link', coalesce(p_payload->>'attendance_status', 'unknown'),
          case when p_payload->>'attendance_status' = 'present' then now() else null end, p_actor_clerk_id, p_actor_clerk_id)
        returning * into v_entry;
      end if;
    else
      insert into public.action_attendance_entries(action_id, display_label, provenance, attendance_status, observed_at, created_by, updated_by)
      values (p_action_id, v_label, 'organizer_entry', coalesce(p_payload->>'attendance_status', 'unknown'),
        case when p_payload->>'attendance_status' = 'present' then now() else null end, p_actor_clerk_id, p_actor_clerk_id)
      returning * into v_entry;
    end if;
  else
    select * into v_entry from public.action_attendance_entries
     where id = p_entry_id and action_id = p_action_id for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
    v_before := to_jsonb(v_entry);
    if v_entry.revision <> p_expected_revision then raise exception 'revision_conflict' using errcode = '40001'; end if;
    if p_operation = 'rename' then
      v_label := btrim(regexp_replace(normalize(coalesce(p_payload->>'display_label', ''), NFC), '[[:space:]]+', ' ', 'g'));
      if length(v_label) not between 1 and 160 then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set display_label = v_label, revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'link' then
      v_clerk := nullif(btrim(p_payload->>'clerk_user_id'), '');
      if v_clerk is null then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set clerk_user_id = v_clerk, provenance = 'organizer_link', revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id and clerk_user_id is null returning * into v_entry;
      if not found then raise exception 'entry_already_linked' using errcode = '23505'; end if;
    elsif p_operation = 'delete' then
      update public.action_attendance_entries set deleted_at = coalesce(deleted_at, now()), deleted_by = coalesce(deleted_by, p_actor_clerk_id), revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'mark' then
      if p_payload->>'attendance_status' not in ('present', 'absent', 'unknown') then raise exception 'input_invalid' using errcode = '22023'; end if;
      if p_payload->>'attendance_status' <> 'unknown' and (v_start_at is null or now() < v_start_at) then
        raise exception 'attendance_before_start' using errcode = 'P0001';
      end if;
      update public.action_attendance_entries set attendance_status = p_payload->>'attendance_status',
        observed_at = case when p_payload->>'attendance_status' = 'unknown' then null else now() end,
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    elsif p_operation = 'category_set' then
      v_category := p_payload->>'demographic_category';
      if coalesce(v_category, '') not in ('child', 'adult', 'retired') then raise exception 'input_invalid' using errcode = '22023'; end if;
      update public.action_attendance_entries set demographic_category = v_category, demographic_category_source = 'organizer',
        revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
       where id = p_entry_id returning * into v_entry;
    else
      raise exception 'operation_invalid' using errcode = '22023';
    end if;
  end if;

  v_result := to_jsonb(v_entry);
  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, v_entry.id, p_actor_clerk_id, p_request_id, p_operation, v_before, v_result);
  return v_result;
end;
$$;

create or replace function public.mutate_action_attendance_demographic_batch(
  p_action_id uuid,
  p_actor_clerk_id text,
  p_request_id uuid,
  p_assignments jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_assignment jsonb;
  v_entry public.action_attendance_entries%rowtype;
  v_before jsonb := '[]'::jsonb;
  v_after jsonb := '[]'::jsonb;
  v_request jsonb;
  v_existing jsonb;
  v_existing_actor text;
  v_existing_operation text;
  v_seen uuid[] := '{}';
  v_entry_id uuid;
  v_category text;
  v_expected_revision integer;
begin
  if p_actor_clerk_id is null or btrim(p_actor_clerk_id) = '' or p_request_id is null
    or p_assignments is null or jsonb_typeof(p_assignments) <> 'array' or jsonb_array_length(p_assignments) not between 1 and 500 then
    raise exception 'input_invalid' using errcode = '22023';
  end if;
  perform 1 from public.actions where id = p_action_id for update;
  if not found then raise exception 'action_not_found' using errcode = 'P0002'; end if;
  select after_value, before_value, actor_id, operation into v_existing, v_request, v_existing_actor, v_existing_operation
    from public.action_attendance_entry_audit where action_id = p_action_id and request_id = p_request_id;
  if found then
    if v_existing_actor <> p_actor_clerk_id or v_existing_operation <> 'category_set_many' or v_request->'assignments' <> p_assignments then
      raise exception 'idempotency_key_reused' using errcode = '22023';
    end if;
    return v_existing;
  end if;

  for v_assignment in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    if coalesce(v_assignment->>'entryId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or coalesce(v_assignment->>'expectedRevision', '') !~ '^[1-9][0-9]*$'
      or coalesce(v_assignment->>'category', '') not in ('child', 'adult', 'retired') then
      raise exception 'input_invalid' using errcode = '22023';
    end if;
    v_entry_id := (v_assignment->>'entryId')::uuid;
    if v_entry_id = any(v_seen) then raise exception 'input_invalid' using errcode = '22023'; end if;
    v_seen := array_append(v_seen, v_entry_id);
    v_expected_revision := (v_assignment->>'expectedRevision')::integer;
    select * into v_entry from public.action_attendance_entries where id = v_entry_id and action_id = p_action_id for update;
    if not found or v_entry.deleted_at is not null then raise exception 'entry_not_found' using errcode = 'P0002'; end if;
    if v_entry.revision <> v_expected_revision then raise exception 'revision_conflict' using errcode = '40001'; end if;
    v_before := v_before || jsonb_build_array(to_jsonb(v_entry));
  end loop;

  for v_assignment in select value from jsonb_array_elements(p_assignments) order by value->>'entryId' loop
    v_entry_id := (v_assignment->>'entryId')::uuid;
    v_category := v_assignment->>'category';
    update public.action_attendance_entries set demographic_category = v_category, demographic_category_source = 'organizer',
      revision = revision + 1, updated_at = now(), updated_by = p_actor_clerk_id
     where id = v_entry_id returning * into v_entry;
    v_after := v_after || jsonb_build_array(to_jsonb(v_entry));
  end loop;

  insert into public.action_attendance_entry_audit(action_id, entry_id, actor_id, request_id, operation, before_value, after_value)
  values (p_action_id, null, p_actor_clerk_id, p_request_id, 'category_set_many',
    jsonb_build_object('assignments', p_assignments, 'entries', v_before), jsonb_build_object('entries', v_after));
  return jsonb_build_object('entries', v_after);
end;
$$;

revoke all on function public.mutate_action_attendance_entry(uuid, text, uuid, text, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.mutate_action_attendance_entry(uuid, text, uuid, text, uuid, integer, jsonb) to service_role;
revoke all on function public.mutate_action_attendance_demographic_batch(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.mutate_action_attendance_demographic_batch(uuid, text, uuid, jsonb) to service_role;
