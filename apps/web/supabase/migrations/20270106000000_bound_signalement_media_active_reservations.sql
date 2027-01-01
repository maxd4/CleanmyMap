-- PURPOSE: Enforce the three-media signalement quota for pending reservations as well as ready objects.
-- CALLER: Server-side signalement-media upload intent and finalization services.
-- AUTHORIZATION_BOUNDARY: Existing service-only writes, parent authorization and RLS remain unchanged.
-- IDEMPOTENCY: The trigger excludes the row being updated; the existing client upload key remains unique.
-- ATOMICITY: A per-signalement transaction advisory lock serializes active reservations and finalization.
-- FAILURE_BEHAVIOR: A fourth pending or ready row raises the existing deterministic PL/pgSQL limit error.
-- SEARCH_PATH: Fixed to public; function remains SECURITY INVOKER.
-- GRANTS: No table, function or role grants are changed.

create or replace function public.enforce_signalement_media_ready_limit()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  active_count integer;
begin
  if new.upload_state in ('pending', 'ready') then
    perform pg_advisory_xact_lock(hashtextextended(new.signalement_id::text, 0));

    select count(*)
      into active_count
      from public.signalement_media
     where signalement_id = new.signalement_id
       and upload_state in ('pending', 'ready')
       and id <> new.id;

    if active_count >= 3 then
      raise exception 'A signalement cannot have more than three active media';
    end if;
  end if;

  new.updated_at = timezone('utc', now());
  return new;
end;
$$;
