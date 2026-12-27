-- PURPOSE: preserve the declared observation date, geometry and retry identity for clean_place in the canonical Trash Spotter row.
-- CALLER: authenticated Web and Mobile POST /api/spots; public map and owner observation projections.
-- AUTHORIZATION_BOUNDARY: keep existing owner identity and status policies; no new table access or grants.
-- IDEMPOTENCY: one non-null request id per Clerk owner for clean_place; retries resolve the existing row.
-- ATOMICITY: additive nullable columns and a partial unique index are one transactional migration.
-- FAILURE_BEHAVIOR: pre-existing rows retain NULL observation dates and request ids; no observation date is backfilled from created_at.
-- SEARCH_PATH: no callable function is added.
-- GRANTS: unchanged; existing RLS and table grants remain authoritative.

alter table public.trash_spotter_spots
  add column if not exists observed_at date,
  add column if not exists creation_request_id text;

alter table public.trash_spotter_spots
  drop constraint if exists trash_spotter_spots_creation_request_id_check;

alter table public.trash_spotter_spots
  add constraint trash_spotter_spots_creation_request_id_check
  check (creation_request_id is null or length(creation_request_id) between 16 and 160);

create unique index if not exists trash_spotter_spots_clean_place_creation_request_uidx
  on public.trash_spotter_spots (created_by_clerk_id, creation_request_id)
  where spot_type = 'clean_place' and creation_request_id is not null;

comment on column public.trash_spotter_spots.observed_at is
  'Optional date supplied for a clean_place observation; NULL means unknown and is distinct from created_at.';

comment on column public.trash_spotter_spots.creation_request_id is
  'Owner-scoped idempotency key for retrying clean_place creation without duplicate rows.';
