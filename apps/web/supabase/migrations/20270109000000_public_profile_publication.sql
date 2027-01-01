-- PURPOSE: store an optional public member page separately from the identity view.
-- CALLER: authenticated settings API writes through service_role; public page server reads one handle.
-- AUTHORIZATION_BOUNDARY: settings have no browser table grants; the read RPC is service_role-only and emits consented fields only.
-- IDEMPOTENCY: the settings row is keyed by profile id; reads do not mutate.
-- ATOMICITY: settings are saved as one row; SQL projection is a single read statement.
-- FAILURE_BEHAVIOR: missing settings or opt-in returns no public page; private source data is never a fallback.
-- SEARCH_PATH: fixed to pg_catalog, public; referenced relations are schema-qualified.
-- GRANTS: table access and read RPC execution are reserved to service_role.

begin;

create table public.profile_publication_preferences (
  user_id text primary key references public.profiles(id) on delete cascade,
  page_enabled boolean not null default false,
  bio text,
  share_gamification boolean not null default false,
  share_activity boolean not null default false,
  share_affiliations boolean not null default false,
  share_territory boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint profile_publication_preferences_bio_length_check
    check (bio is null or char_length(bio) <= 500)
);

alter table public.profile_publication_preferences enable row level security;
revoke all on table public.profile_publication_preferences
  from public, anon, authenticated, service_role;
grant select, insert, update, delete
  on table public.profile_publication_preferences to service_role;

comment on table public.profile_publication_preferences is
  'Private owner choices for an optional public member page. Browser roles never access this table directly.';
comment on column public.profile_publication_preferences.share_affiliations is
  'Consent preference only. No affiliation is projected until a separately authorized public affiliation source exists.';

create or replace function public.read_public_member_profile(p_handle text)
returns table (
  profile_id text,
  display_name text,
  handle text,
  previous_handle text,
  avatar_url text,
  bio text,
  gamification_level integer,
  gamification_xp_validated numeric,
  activity_confirmed_actions integer,
  territory_label text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    p.id,
    pp.display_name,
    pp.handle,
    pp.previous_handle,
    pp.avatar_url,
    pref.bio,
    case when pref.share_gamification then gp.current_level end,
    case when pref.share_gamification then gp.xp_validated end,
    case when pref.share_activity then activity.confirmed_actions end,
    case
      when pref.share_territory and p.paris_arrondissement between 1 and 20 then 'Paris'
      else null
    end
  from public.public_profiles pp
  join public.profiles p on p.id = pp.id
  join public.profile_publication_preferences pref
    on pref.user_id = p.id and pref.page_enabled
  left join public.progression_profiles gp
    on gp.user_id = p.id and pref.share_gamification
  left join lateral (
    select count(distinct ap.action_id)::integer as confirmed_actions
    from public.action_participants ap
    join public.action_participant_visibility_consents c
      on c.action_id = ap.action_id
     and c.user_id = ap.user_id
     and c.revoked_at is null
     and c.age_eligible
    join public.actions a on a.id = ap.action_id
    where pref.share_activity
      and ap.user_id = p.id
      and ap.participation_status = 'confirmed'
      and a.status = 'approved'
      and coalesce(a.access_mode, 'public') = 'public'
      and coalesce(a.moderation_visibility, 'visible') = 'visible'
      and coalesce(a.review_state, 'not_required') in ('not_required', 'approved')
      and coalesce(a.data_provenance, 'unknown') <> 'test'
      and a.published_at is not null
      and coalesce(a.action_phase, 'post_action_complete') = 'post_action_complete'
  ) activity on true
  where pp.handle = lower(btrim(coalesce(p_handle, '')))
    and char_length(btrim(coalesce(p_handle, ''))) between 3 and 30
    and btrim(p_handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
  limit 1
$$;

revoke all on function public.read_public_member_profile(text)
  from public, anon, authenticated, service_role;
grant execute on function public.read_public_member_profile(text) to service_role;

comment on function public.read_public_member_profile(text) is
  'Server-only public page projection. Uses public_profiles for identity, validated gamification, confirmed visible completed activity, and only a coarse Paris label; never reads profiles.metadata or private affiliations.';

commit;
