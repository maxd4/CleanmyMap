-- PURPOSE: allow the private attendance registry to record the provenance produced by an authorized member claim.
-- CALLER: link_claimed_attendance_entry_on_confirmation, reached only through the service-side review flow.
-- AUTHORIZATION_BOUNDARY: keep existing RLS, grants, reviewer validation, action/entry match, and audit trigger behavior unchanged.
-- IDEMPOTENCY: the existing claim and confirmation path remains idempotent; this migration changes only the allowed provenance value.
-- ATOMICITY: constraint update is transactional and existing rows are validated before commit.
-- FAILURE_BEHAVIOR: provenance values outside the four documented sources remain rejected.
-- SEARCH_PATH: no function or search_path change.
-- GRANTS: no privilege changes.

alter table public.action_attendance_entries
  drop constraint action_attendance_entries_provenance_check;

alter table public.action_attendance_entries
  add constraint action_attendance_entries_provenance_check
  check (provenance in (
    'confirmed_registration',
    'organizer_entry',
    'organizer_link',
    'member_claim'
  ));
