-- PURPOSE: restore UTC-based public eligibility for structured action needs.
-- CALLER: existing server-only service_role reader.
-- AUTHORIZATION_BOUNDARY: only published, visible, reviewed public future actions qualify; expiry and access-mode checks remain in place.
-- IDEMPOTENCY: CREATE OR REPLACE preserves the RPC signature.
-- ATOMICITY: function replacement and grants are transactional DDL.
-- FAILURE_BEHAVIOR: ineligible, expired or inaccessible needs return false.
-- SEARCH_PATH: pinned to pg_catalog, public.
-- GRANTS: service_role only, unchanged.

create or replace function public.is_public_open_action_need(p_need_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.action_needs n
    join public.actions a on a.id = n.action_id
    where n.id = p_need_id
      and n.status = 'open'
      and (n.expires_at is null or n.expires_at >= now())
      and coalesce(a.access_mode, 'public') = 'public'
      and public.is_public_future_pre_action_v2(
        a.action_phase, a.published_at, a.moderation_visibility,
        a.status, a.event_start_at
      )
      and coalesce(a.review_state, 'not_required') in ('not_required', 'approved')
  );
$$;

revoke all on function public.is_public_open_action_need(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.is_public_open_action_need(uuid)
  to service_role;
