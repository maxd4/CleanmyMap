-- PURPOSE: allow the server-only private account-erasure handler to delete its three owned tables.
-- CALLER: server-side service_role handler after orchestration authorization; production execution remains globally disabled.
-- AUTHORIZATION_BOUNDARY: grant DELETE only to service_role on exactly these three tables.
-- IDEMPOTENCY: PostgreSQL grants are repeatable; row deletion remains owner-scoped and bounded by the handler.
-- ATOMICITY: PostgreSQL applies the table grants transactionally.
-- FAILURE_BEHAVIOR: absent privilege keeps the handler operation failed and retryable.
-- SEARCH_PATH: no function or SECURITY DEFINER object is introduced.

grant delete on table
  public.notification_preferences,
  public.personal_ai_action_links,
  public.personal_ai_link_requests
to service_role;
