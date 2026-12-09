-- Forward-only repair: pre-action creation (including SPOGOMI parent event
-- setup before participant consolidation) can start with 0 or unknown
-- expected participants when no typed volunteer composition is declared.
-- PURPOSE: allow 0 or NULL volunteers_count for pre_action without typed composition.
-- CALLER: service_role via create_action_with_relations / createAction.
-- AUTHORIZATION_BOUNDARY: create_action_with_relations_legacy remains revoked from client roles.
-- IDEMPOTENCY: create_action_with_relations_legacy keeps client_request_id/fingerprint semantics.
-- ATOMICITY: atomic inside caller transaction.
-- FAILURE_BEHAVIOR: still rejects negative/oversized counts, typed compositions with total < 1, and post-action actions with total < 1.
-- SEARCH_PATH: pinned to public, pg_catalog on create_action_with_relations_legacy.
-- GRANTS: unchanged (revoked from public, anon, authenticated, service_role).

do $migration$
declare
  function_definition text;
  current_guard text := $current$
  if p_action->>'volunteers_count' is null
     or p_action->>'volunteers_count' !~ '^[0-9]+$'
     or (p_action->>'volunteers_count')::integer not between 1 and 500 then
    raise exception 'action_creation_volunteer_total_invalid' using errcode = '22023';
  end if;
  if (p_action->>'children_count' is not null and p_action->>'children_count' !~ '^[0-9]+$')
     or (p_action->>'adult_count' is not null and p_action->>'adult_count' !~ '^[0-9]+$')
     or (p_action->>'retired_count' is not null and p_action->>'retired_count' !~ '^[0-9]+$') then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
  if coalesce((p_action->>'children_count')::integer, 0)
     + coalesce((p_action->>'adult_count')::integer, 0)
     + coalesce((p_action->>'retired_count')::integer, 0)
     > (p_action->>'volunteers_count')::integer then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
  if (p_action->>'children_count' is not null and (p_action->>'children_count')::integer not between 0 and 500)
     or (p_action->>'adult_count' is not null and (p_action->>'adult_count')::integer not between 0 and 500)
     or (p_action->>'retired_count' is not null and (p_action->>'retired_count')::integer not between 0 and 500) then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
$current$;
  new_guard text := $new$
  if p_action->>'volunteers_count' is not null and (
    p_action->>'volunteers_count' !~ '^[0-9]+$'
    or (p_action->>'volunteers_count')::integer not between 0 and 500
  ) then
    raise exception 'action_creation_volunteer_total_invalid' using errcode = '22023';
  end if;
  if (
    p_action->>'children_count' is not null
    or p_action->>'adult_count' is not null
    or p_action->>'retired_count' is not null
    or coalesce(p_action->>'action_phase', 'post_action_complete') <> 'pre_action'
  ) and (
    p_action->>'volunteers_count' is null
    or (p_action->>'volunteers_count')::integer < 1
  ) then
    raise exception 'action_creation_volunteer_total_invalid' using errcode = '22023';
  end if;
  if (p_action->>'children_count' is not null and p_action->>'children_count' !~ '^[0-9]+$')
     or (p_action->>'adult_count' is not null and p_action->>'adult_count' !~ '^[0-9]+$')
     or (p_action->>'retired_count' is not null and p_action->>'retired_count' !~ '^[0-9]+$') then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
  if coalesce((p_action->>'children_count')::integer, 0)
     + coalesce((p_action->>'adult_count')::integer, 0)
     + coalesce((p_action->>'retired_count')::integer, 0)
     > (p_action->>'volunteers_count')::integer then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
  if (p_action->>'children_count' is not null and (p_action->>'children_count')::integer not between 0 and 500)
     or (p_action->>'adult_count' is not null and (p_action->>'adult_count')::integer not between 0 and 500)
     or (p_action->>'retired_count' is not null and (p_action->>'retired_count')::integer not between 0 and 500) then
    raise exception 'action_creation_volunteer_composition_invalid' using errcode = '22023';
  end if;
$new$;
begin
  select pg_get_functiondef('public.create_action_with_relations_legacy(jsonb,jsonb,jsonb,text,text,text,boolean)'::regprocedure)
  into function_definition;
  if position(current_guard in function_definition) = 0 then
    raise exception 'expected volunteer total/composition guard not found in create_action_with_relations_legacy';
  end if;
  function_definition := replace(function_definition, current_guard, new_guard);
  execute function_definition;
end;
$migration$;
