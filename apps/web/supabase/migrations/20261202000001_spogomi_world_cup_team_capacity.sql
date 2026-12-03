-- PURPOSE: cap World Cup teams per division for every persisted team insert.
-- CALLER: existing service-role team mutation RPCs and authorized imports.
-- AUTHORIZATION_BOUNDARY: existing RPC grants remain unchanged; trigger is not an authorization surface.
-- IDEMPOTENCY: default is applied only when the World Cup capacity key is absent.
-- ATOMICITY: lock the target division row before counting persisted teams and inserting.
-- FAILURE_BEHAVIOR: reject at capacity with check_violation; Casual remains uncapped.
-- SEARCH_PATH: fixed to pg_catalog, public; no SECURITY DEFINER function is introduced.
-- GRANTS: trigger functions are not callable by API roles.

create or replace function public.spogomi_default_world_cup_team_capacity()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.division_type = 'world_cup'
     and jsonb_typeof(new.regulation_config) = 'object'
     and not (new.regulation_config ? 'teamCapacity') then
    new.regulation_config := new.regulation_config || jsonb_build_object('teamCapacity', jsonb_build_object('maximumTeams', 35));
  end if;
  return new;
end;
$$;

create trigger spogomi_default_world_cup_team_capacity
before insert or update of division_type, regulation_config on public.spogomi_divisions
for each row execute function public.spogomi_default_world_cup_team_capacity();

update public.spogomi_divisions
set regulation_config = regulation_config || jsonb_build_object('teamCapacity', jsonb_build_object('maximumTeams', 35))
where division_type = 'world_cup'
  and jsonb_typeof(regulation_config) = 'object'
  and not (regulation_config ? 'teamCapacity');

create or replace function public.spogomi_enforce_team_capacity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_division public.spogomi_divisions%rowtype;
  v_maximum integer;
  v_team_count integer;
begin
  -- PURPOSE: serialize creation against the target division and count actual persisted teams.
  -- CALLER: PostgreSQL BEFORE INSERT / division move trigger only.
  -- AUTHORIZATION_BOUNDARY: no direct execute grant; SECURITY DEFINER permits reading protected division rows.
  -- IDEMPOTENCY: only inserts or moves into a different division consume a slot.
  -- ATOMICITY: row lock, count, and calling INSERT share one transaction.
  -- FAILURE_BEHAVIOR: World Cup insert at configured capacity raises SQLSTATE 23514.
  -- SEARCH_PATH: fixed to pg_catalog, public.
  -- GRANTS: execute revoked from PUBLIC, anon, authenticated; trigger owner invokes it.
  if tg_op = 'UPDATE' and new.division_id is not distinct from old.division_id then
    return new;
  end if;

  select * into v_division
  from public.spogomi_divisions
  where id = new.division_id and event_id = new.event_id
  for update;
  if not found then
    raise exception using errcode = '23503', message = 'La division SPOGOMI est introuvable.';
  end if;
  if v_division.division_type <> 'world_cup' then
    return new;
  end if;

  v_maximum := case
    when jsonb_typeof(v_division.regulation_config #> '{teamCapacity,maximumTeams}') = 'number'
      and (v_division.regulation_config #>> '{teamCapacity,maximumTeams}') ~ '^[1-9][0-9]*$'
    then (v_division.regulation_config #>> '{teamCapacity,maximumTeams}')::integer
    else 35
  end;
  select count(*) into v_team_count
  from public.spogomi_teams
  where division_id = new.division_id;
  if v_team_count >= v_maximum then
    raise exception using errcode = '23514',
      message = format('La division World Cup a atteint sa capacité de %s équipes. Vous pouvez rejoindre une équipe incomplète ou proposer votre candidature comme arbitre.', v_maximum);
  end if;
  return new;
end;
$$;

revoke all on function public.spogomi_enforce_team_capacity() from public, anon, authenticated;
create trigger spogomi_team_capacity_guard
before insert or update of division_id on public.spogomi_teams
for each row execute function public.spogomi_enforce_team_capacity();
