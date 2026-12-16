-- Forward-only integrity fix for SPOGOMI event chat scope check.
-- PURPOSE: require spogomi_room IS NOT NULL on channel_type = 'spogomi_event'
-- so PostgreSQL never evaluates the CHECK constraint to UNKNOWN when spogomi_room is NULL.
-- CALLER: schema constraint enforced on all inserts/updates to public.app_messages.
-- AUTHORIZATION_BOUNDARY: preserves all existing RLS policies, triggers, and RPC grants.
-- IDEMPOTENCY: drops and recreates app_messages_spogomi_scope_check deterministically.
-- ATOMICITY: single DDL constraint replacement on public.app_messages.
-- FAILURE_BEHAVIOR: rejects any spogomi_event row with NULL or invalid spogomi_room (SQLSTATE 23514).

alter table public.app_messages
  drop constraint if exists app_messages_spogomi_scope_check;

alter table public.app_messages
  add constraint app_messages_spogomi_scope_check
    check (
      (channel_type = 'spogomi_event'
        and spogomi_event_id is not null
        and spogomi_room is not null
        and spogomi_room in ('general', 'coordination', 'teams')
        and topic_id is null
        and recipient_id is null
        and conversation_id is null
        and related_event_id is null
        and action_id is null
        and official_action_publication_id is null
        and arrondissement_id is null
        and zone_name is null
        and message_kind = 'message'
        and attachment_url is null
        and attachment_type is null
        and attachment_expires_at is null
        and attachment_path is null
        and feedback_reply_operation_id is null
        and feedback_reply_feedback_id is null)
      or (channel_type <> 'spogomi_event'
        and spogomi_event_id is null
        and spogomi_room is null)
    );
