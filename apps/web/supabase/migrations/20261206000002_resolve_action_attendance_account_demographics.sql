-- PURPOSE: project account demographic categories only while the current preference and this action's sharing consent are both active.
-- CALLER: authorized server-side attendance registry projections.
-- AUTHORIZATION_BOUNDARY: service_role only; action manager authorization remains enforced by the API before projection.
-- IDEMPOTENCY: read-only projection; not applicable.
-- ATOMICITY: consent and preference are read in one stable SQL statement snapshot.
-- FAILURE_BEHAVIOR: invalid/missing inputs or no active consent produce no category rows; callers fail closed on RPC errors.
-- SEARCH_PATH: SECURITY INVOKER pins pg_catalog, public.
-- GRANTS: executable only by service_role; private source tables remain service_role-only.

create or replace function public.resolve_action_attendance_account_demographics(
  p_action_id uuid,
  p_user_ids text[]
)
returns table(user_id text, demographic_category text)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select preference.user_id, preference.demographic_category
  from unnest(coalesce(p_user_ids, array[]::text[])) requested(user_id)
  join public.action_attendance_demographic_share_consents consent
    on consent.action_id = p_action_id
   and consent.user_id = requested.user_id
   and consent.consented_at is not null
   and consent.revoked_at is null
  join public.private_profile_demographic_preferences preference
    on preference.user_id = consent.user_id
  where preference.demographic_category in ('child', 'adult', 'retired');
$$;

revoke all on function public.resolve_action_attendance_account_demographics(uuid, text[]) from public, anon, authenticated;
grant execute on function public.resolve_action_attendance_account_demographics(uuid, text[]) to service_role;
