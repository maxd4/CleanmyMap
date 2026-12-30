-- PURPOSE: Persist revocable Clerk-to-territory mandates with minimal audit data.
-- CALLER: Authorized server code using service_role; browser roles have no table privileges.
-- AUTHORIZATION_BOUNDARY: RLS is enabled with no client policy; only server service_role has scoped grants.
-- IDEMPOTENCY: CREATE TABLE/INDEX/TRIGGER are guarded for safe migration replay.
-- ATOMICITY: Schema, grants, and revocation trigger are installed in one transaction.
-- FAILURE_BEHAVIOR: Invalid or repeated revocation updates fail with check_violation.
-- SEARCH_PATH: Trigger function is SECURITY INVOKER with pg_catalog search_path.
-- GRANTS: service_role can select/create assignments and set revocation fields; DELETE is not granted.

begin;

create table if not exists public.territorial_assignments (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text not null check (length(btrim(clerk_user_id)) > 0),
  territory_type text not null
    check (territory_type = 'paris_arrondissement'),
  territory_code text not null
    check (territory_code ~ '^(?:[1-9]|1[0-9]|20)$'),
  assigned_by_clerk_id text not null check (length(btrim(assigned_by_clerk_id)) > 0),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  revoked_at timestamptz,
  revoked_by_clerk_id text,
  created_at timestamptz not null default now(),
  constraint territorial_assignments_validity_order
    check (valid_until is null or valid_until > valid_from),
  constraint territorial_assignments_revocation_audit
    check (
      (revoked_at is null and revoked_by_clerk_id is null)
      or (
        revoked_at is not null
        and revoked_by_clerk_id is not null
        and length(btrim(revoked_by_clerk_id)) > 0
      )
    )
);

create unique index if not exists territorial_assignments_one_unrevoked_mandate
  on public.territorial_assignments (clerk_user_id, territory_type, territory_code)
  where revoked_at is null;

create or replace function public.prevent_territorial_assignment_reactivation()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
  if old.revoked_at is not null
     or new.revoked_at is null
     or new.revoked_by_clerk_id is null then
    raise exception 'territorial assignment revocation is irreversible'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists territorial_assignments_irreversible_revocation
  on public.territorial_assignments;
create trigger territorial_assignments_irreversible_revocation
before update of revoked_at, revoked_by_clerk_id
on public.territorial_assignments
for each row execute function public.prevent_territorial_assignment_reactivation();

alter table public.territorial_assignments enable row level security;
revoke all on table public.territorial_assignments from public, anon, authenticated;
grant select on table public.territorial_assignments to service_role;
grant insert (
  clerk_user_id,
  territory_type,
  territory_code,
  assigned_by_clerk_id,
  valid_from,
  valid_until
) on public.territorial_assignments to service_role;
grant update (revoked_at, revoked_by_clerk_id)
  on public.territorial_assignments to service_role;
revoke all on function public.prevent_territorial_assignment_reactivation()
  from public, anon, authenticated, service_role;

comment on table public.territorial_assignments is
  'Canonical revocable Clerk territory mandates. Service role only; one unrevoked row per user and territory, with assignment and revocation actor timestamps.';

commit;
