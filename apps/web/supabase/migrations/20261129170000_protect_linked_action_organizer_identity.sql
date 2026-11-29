-- Keep a verified organization link bound to its canonical company identity.
-- PURPOSE: prevent edits from substituting the company identity verified at link time.
-- CALLER: action updates through the existing Actions write owner.
-- AUTHORIZATION_BOUNDARY: trigger derives the allowed organizer reference from the active organization link.
-- IDEMPOTENCY: repeated updates preserving the same company identity remain valid.
-- ATOMICITY: the guard runs in the same transaction as the action update.
-- FAILURE_BEHAVIOR: incompatible identity changes abort with SQLSTATE 23514.
-- SEARCH_PATH: pinned to public, pg_catalog.
-- GRANTS: trigger function is not executable by application roles.
create or replace function public.prevent_linked_action_organizer_substitution()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
begin
  if exists (
    select 1
    from public.action_organizations ao
    join public.organizations o on o.id = ao.organization_id
    where ao.action_id = old.id
      and (new.organizer_type is distinct from 'company' or new.organizer_id is distinct from o.organizer_ref)
  ) then
    raise exception using errcode = '23514', message = 'linked action organizer identity is immutable';
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_linked_action_organizer_substitution() from public, anon, authenticated, service_role;
drop trigger if exists actions_prevent_linked_organizer_substitution on public.actions;
create trigger actions_prevent_linked_organizer_substitution
before update of organizer_type, organizer_id on public.actions
for each row execute function public.prevent_linked_action_organizer_substitution();
