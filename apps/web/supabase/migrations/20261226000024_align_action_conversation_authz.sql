-- Forward-only alignment of private.can_view_action_conversation with
-- resolveActionDiscussionAccess: phase-scoped participation store, active
-- admin/max role override via current_profile_active_role(), and removal of
-- standalone action_conversation_members authorization.
-- PURPOSE: ensure SQL conversation visibility matches the server API contract.
-- CALLER: action_conversations RLS and list_authorized_action_discussions RPC.
-- AUTHORIZATION_BOUNDARY: exclusions and publication availability remain
-- mandatory; active role admin/max grants access unless excluded.
-- IDEMPOTENCY: create or replace function deterministically.
-- ATOMICITY: single function replacement.
-- FAILURE_BEHAVIOR: unauthenticated callers, excluded users, pending/cancelled
-- memberships, or mismatched phase stores return false.
-- SEARCH_PATH: pg_catalog with fully qualified objects.

create or replace function private.can_view_action_conversation(p_conversation_id uuid)
returns boolean
language sql security definer stable
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.action_conversations c
    join public.actions a on a.id = c.action_id
    where c.id = p_conversation_id
      and public.is_action_discussion_available_utc(
        a.action_phase, a.published_at, a.moderation_visibility,
        a.status, a.review_state, a.event_start_at
      )
      and (select auth.role()) = 'authenticated'
      and (select auth.jwt()) ->> 'sub' is not null
      and not exists (
        select 1 from public.action_conversation_exclusions e
        where e.conversation_id = c.id
          and e.user_id = (select auth.jwt()) ->> 'sub'
          and e.active
      )
      and (
        public.current_profile_active_role() in ('admin', 'max')
        or a.created_by_clerk_id = (select auth.jwt()) ->> 'sub'
        or exists (select 1 from public.action_organizers ao
          where ao.action_id = a.id
            and ao.organizer_clerk_id = (select auth.jwt()) ->> 'sub')
        or (
          a.action_phase in ('pre_action', 'post_action_draft')
          and exists (select 1 from public.action_registrations ar
            where ar.action_id = a.id
              and ar.user_id = (select auth.jwt()) ->> 'sub'
              and ar.registration_status = 'confirmed')
        )
        or (
          coalesce(a.action_phase, 'post_action_complete') not in ('pre_action', 'post_action_draft')
          and exists (select 1 from public.action_participants ap
            where ap.action_id = a.id
              and ap.user_id = (select auth.jwt()) ->> 'sub'
              and ap.participation_status = 'confirmed')
        )
      )
  );
$$;
