-- PURPOSE: permit the server-only Reports erasure handler to delete owned generation history.
-- CALLER: the server-only service role after account-erasure orchestration authorizes the target.
-- AUTHORIZATION_BOUNDARY: no browser role gains access; the handler scopes by created_by_clerk_id.
-- IDEMPOTENCY: repeated scoped DELETE statements are safe after a completed batch.
-- ATOMICITY: PostgreSQL applies the grant atomically; row deletion remains per bounded handler batch.
-- FAILURE_BEHAVIOR: revoked service_role privilege blocks deletion and surfaces to the handler.
-- SEARCH_PATH: no function or SECURITY DEFINER object is introduced.
-- GRANTS: add only DELETE on report_generations to service_role.

grant delete on table public.report_generations to service_role;
