-- PURPOSE: add a bounded, consented action list to the public member profile read model.
-- CALLER: the server-only public member profile loader.
-- AUTHORIZATION_BOUNDARY: this RPC is service_role-only; no browser role gets access.
-- IDEMPOTENCY: versioned function definition; reads do not mutate.
-- ATOMICITY: function replacement is transactional.
-- FAILURE_BEHAVIOR: activity fields are empty/null when activity publication is disabled.
-- SEARCH_PATH: fixed; all relations are schema-qualified.
-- GRANTS: service_role only.

begin;

create or replace function public.read_public_member_profile_v2(
  p_handle text,
  p_actions_page integer default 0
)
returns table (
  profile_id text,
  display_name text,
  handle text,
  previous_handle text,
  avatar_url text,
  bio text,
  share_gamification boolean,
  gamification_level integer,
  gamification_xp_validated numeric,
  share_activity boolean,
  activity_confirmed_actions integer,
  activity_actions jsonb,
  activity_actions_has_more boolean,
  territory_label text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with profile as (
    select p.id, pp.display_name, pp.handle, pp.previous_handle, pp.avatar_url,
      pref.bio, pref.share_gamification, pref.share_activity, pref.share_territory,
      gp.current_level, gp.xp_validated, p.paris_arrondissement
    from public.public_profiles pp
    join public.profiles p on p.id = pp.id
    join public.profile_publication_preferences pref
      on pref.user_id = p.id and pref.page_enabled
    left join public.progression_profiles gp
      on gp.user_id = p.id and pref.share_gamification
    where pp.handle = lower(btrim(coalesce(p_handle, '')))
      and char_length(btrim(coalesce(p_handle, ''))) between 3 and 30
      and btrim(p_handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
    limit 1
  ), eligible_actions as (
    select distinct a.id, a.action_date, a.type
    from profile pr
    join public.action_participants ap
      on ap.user_id = pr.id and ap.participation_status = 'confirmed'
    join public.action_participant_visibility_consents c
      on c.action_id = ap.action_id and c.user_id = ap.user_id
     and c.revoked_at is null and c.age_eligible
    join public.actions a on a.id = ap.action_id
    where pr.share_activity
      and a.status = 'approved'
      and coalesce(a.access_mode, 'public') = 'public'
      and coalesce(a.moderation_visibility, 'visible') = 'visible'
      and coalesce(a.review_state, 'not_required') in ('not_required', 'approved')
      and coalesce(a.data_provenance, 'unknown') <> 'test'
      and a.published_at is not null
      and a.cancelled_at is null
      and coalesce(a.action_phase, 'post_action_complete') = 'post_action_complete'
  ), bounded_page as (
    select page_rows.id, page_rows.action_date, page_rows.type,
      row_number() over (order by page_rows.action_date desc, page_rows.id) as page_position
    from (
      select eligible_actions.id, eligible_actions.action_date, eligible_actions.type
      from eligible_actions
      order by eligible_actions.action_date desc, eligible_actions.id
      offset (least(greatest(coalesce(p_actions_page, 0), 0), 100) * 10)
      limit 11
    ) page_rows
  ), activity as (
    select coalesce(jsonb_agg(jsonb_build_object(
        'date', action_date,
        'type', type
      ) order by action_date desc, id) filter (where page_position <= 10), '[]'::jsonb) as actions,
      coalesce(bool_or(page_position = 11), false) as has_more
    from bounded_page
  )
  select
    pr.id, pr.display_name, pr.handle, pr.previous_handle, pr.avatar_url, pr.bio,
    pr.share_gamification,
    case when pr.share_gamification then pr.current_level end,
    case when pr.share_gamification then pr.xp_validated end,
    pr.share_activity,
    case when pr.share_activity then (select count(*)::integer from eligible_actions) end,
    case when pr.share_activity then activity.actions else '[]'::jsonb end,
    case when pr.share_activity then activity.has_more else false end,
    case when pr.share_territory and pr.paris_arrondissement between 1 and 20 then 'Paris' else null end
  from profile pr
  cross join activity
$$;

revoke all on function public.read_public_member_profile_v2(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.read_public_member_profile_v2(text, integer) to service_role;

comment on function public.read_public_member_profile_v2(text, integer) is
  'Server-only public profile projection. Action rows require confirmed participation, active eligible consent, and public approved completed visibility; the action list is capped at ten rows per bounded page.';

commit;
