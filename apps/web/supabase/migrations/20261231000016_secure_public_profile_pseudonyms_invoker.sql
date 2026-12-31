-- ACC-001-SQL: keep cached public labels pseudonymous when the profile mode
-- is pseudo or absent, and normalize only those cached values in place.
--
-- PURPOSE: prevent historical profiles.display_name values from leaking through
-- the public profile view when the effective display mode is pseudonymous.
-- CALLER: anon, authenticated and service_role read public.public_profiles;
-- migration owner performs the bounded cache normalization.
-- AUTHORIZATION_BOUNDARY: public reads remain limited to the four existing
-- columns; only an explicit full_name mode may expose display_name.
-- IDEMPOTENCY: the UPDATE changes only pseudo/NULL rows whose cached value is
-- not already the valid public handle or the generic label.
-- ATOMICITY: view replacement and normalization run in one migration.
-- FAILURE_BEHAVIOR: a failed statement rolls back the migration transaction.
-- SEARCH_PATH: the projection helper fixes pg_catalog, public; all objects are qualified.
-- GRANTS: preserve the existing minimal SELECT grant on public.public_profiles.

create or replace function public.public_profile_display_name(p_profile_id text)
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when coalesce(p.display_name_mode, 'pseudo') = 'full_name' then p.display_name
    when btrim(coalesce(p.handle, '')) <> ''
      and char_length(btrim(p.handle)) between 1 and 30
      and btrim(p.handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
      and btrim(p.handle) <> all (array[
        'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
      ]::text[])
      then btrim(p.handle)
    else 'Membre'
  end
  from public.profiles p
  where p.id = p_profile_id
  limit 1
$$;

revoke all on function public.public_profile_display_name(text)
  from public, anon, authenticated, service_role;
grant execute on function public.public_profile_display_name(text)
  to anon, authenticated, service_role;

create or replace view public.public_profiles
with (security_barrier = true, security_invoker = true)
as
select
  id,
  public.public_profile_display_name(id) as display_name,
  handle,
  avatar_url
from public.profiles;

comment on view public.public_profiles is
  'Public profile identity only. Pseudonymous or unset display modes expose a valid handle or the generic Membre label; private profile metadata, roles, referrals, consent and synchronization fields remain on public.profiles.';

comment on function public.public_profile_display_name(text) is
  'Public-safe projection used by public.public_profiles. An explicit full_name mode returns display_name; every other or unset mode returns only a valid handle or Membre.';

revoke all on table public.public_profiles
  from public, anon, authenticated, service_role;
grant select on table public.public_profiles
  to anon, authenticated, service_role;

update public.profiles
set display_name = case
  when btrim(coalesce(handle, '')) <> ''
    and char_length(btrim(handle)) between 1 and 30
    and btrim(handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
    and btrim(handle) <> all (array[
      'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
    ]::text[])
    then btrim(handle)
  else 'Membre'
end
where (display_name_mode is null or display_name_mode = 'pseudo')
  and display_name is distinct from case
    when btrim(coalesce(handle, '')) <> ''
      and char_length(btrim(handle)) between 1 and 30
      and btrim(handle) collate "C" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'
      and btrim(handle) <> all (array[
        'admin', 'api', 'auth', 'cleanmymap', 'support', 'system', 'user'
      ]::text[])
      then btrim(handle)
    else 'Membre'
  end;
