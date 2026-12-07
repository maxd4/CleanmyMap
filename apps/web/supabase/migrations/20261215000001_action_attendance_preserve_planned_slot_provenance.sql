-- PURPOSE: preserve both organizer-created and system-created planned attendance entries while accepting reviewed member claims.
-- CALLER: the existing attendance-entry check constraint validates direct writes and service-side RPC results.
-- AUTHORIZATION_BOUNDARY: no role, RLS policy, grant, or function permission changes.
-- IDEMPOTENCY: migration is append-only and applies once through the canonical migration history.
-- ATOMICITY: constraint replacement is transactional and PostgreSQL validates existing rows before commit.
-- FAILURE_BEHAVIOR: provenance outside the five established values remains rejected.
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
    'planned_slot',
    'member_claim'
  ));
