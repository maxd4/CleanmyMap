-- PURPOSE: project existing World Cup team proof contracts in one organizer request.
-- CALLER: organizer management projection through service_role only.
-- AUTHORIZATION_BOUNDARY: delegates each result to the canonical per-team validation owner.
-- QUERY_SHAPE: one RPC round trip for the active division; no application-level N+1 calls.
-- FAILURE_BEHAVIOR: invalid divisions and non-service callers fail closed.

create or replace function public.spogomi_world_cup_division_team_validations(p_event_id uuid,p_division_id uuid)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, public as $$
declare v_result jsonb;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception using errcode='42501',message='spogomi_team_validation_requires_service_role';
  end if;
  if not exists(select 1 from public.spogomi_divisions where id=p_division_id and event_id=p_event_id and division_type='world_cup') then
    raise exception using errcode='22023',message='spogomi_world_cup_division_required';
  end if;
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'teamId', t.id,
      'validation', public.spogomi_world_cup_team_validation(p_event_id,p_division_id,t.id)
    ) order by t.team_number
  ),'[]'::jsonb)
  into v_result
  from public.spogomi_teams t
  where t.event_id=p_event_id and t.division_id=p_division_id;
  return v_result;
end;
$$;

revoke all on function public.spogomi_world_cup_division_team_validations(uuid,uuid) from public,anon,authenticated;
grant execute on function public.spogomi_world_cup_division_team_validations(uuid,uuid) to service_role;
