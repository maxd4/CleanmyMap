begin;

-- PURPOSE: expose only the database columns consumed by direct public reads.
-- CALLER: anon/authenticated Data API clients; authorized application services.
-- AUTHORIZATION_BOUNDARY: RLS still filters rows; column ACLs exclude internal
--   action/organizer/signalement fields; service_role keeps its existing ACLs.
-- IDEMPOTENCY: revokes and grants converge to the same explicit allowlists.
-- ATOMICITY: all privilege changes commit or roll back together.
-- FAILURE_BEHAVIOR: PostgreSQL rejects any direct read or write outside grants.
-- SEARCH_PATH: no function or unqualified relation resolution is introduced.
-- GRANTS: actions resume fields; public organizer labels; validated spot fields.

revoke all privileges on table public.actions
  from public, anon, authenticated;
do $$
declare
  column_name text;
begin
  for column_name in
    select a.attname
    from pg_attribute a
    where a.attrelid = 'public.actions'::regclass
      and a.attnum > 0
      and not a.attisdropped
  loop
    execute format(
      'revoke select (%I) on table public.actions from public, anon, authenticated',
      column_name
    );
  end loop;
end;
$$;

grant select (
  id,
  action_date,
  event_start_time,
  action_timezone,
  event_start_at,
  status,
  review_state,
  published_at,
  moderation_visibility,
  action_phase,
  access_mode
) on table public.actions to anon, authenticated;

revoke all privileges on table public.action_organizers
  from public, anon, authenticated;
do $$
declare
  column_name text;
begin
  for column_name in
    select a.attname
    from pg_attribute a
    where a.attrelid = 'public.action_organizers'::regclass
      and a.attnum > 0
      and not a.attisdropped
  loop
    execute format(
      'revoke select (%I) on table public.action_organizers from public, anon, authenticated',
      column_name
    );
  end loop;
end;
$$;
grant select (
  action_id,
  created_at,
  is_primary,
  organizer_handle,
  organizer_label
) on table public.action_organizers to anon, authenticated;

revoke all privileges on table public.trash_spotter_spots
  from public, anon, authenticated;
do $$
declare
  column_name text;
begin
  for column_name in
    select a.attname
    from pg_attribute a
    where a.attrelid = 'public.trash_spotter_spots'::regclass
      and a.attnum > 0
      and not a.attisdropped
  loop
    execute format(
      'revoke all (%I) on table public.trash_spotter_spots from public, anon, authenticated',
      column_name
    );
  end loop;
end;
$$;
grant select (
  id,
  created_at,
  label,
  spot_type,
  latitude,
  longitude,
  status
) on table public.trash_spotter_spots to anon, authenticated;

commit;
