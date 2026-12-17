-- Forward-only alignment of action conversation read authorization and
-- keyset-paginated discussion projection without widening public.actions RLS.
-- PURPOSE: align private.can_view_action_conversation with confirmed-only
-- membership and expose list_authorized_action_discussions for sidebar loading.
-- CALLER: authenticated chat sidebar via Clerk RLS client.
-- AUTHORIZATION_BOUNDARY: enforces private.can_view_action_conversation(id)
-- for every row; never widens direct SELECT on public.actions.
-- IDEMPOTENCY: create or replace functions deterministically.
-- ATOMICITY: single read-only keyset query with +1 lookahead.
-- FAILURE_BEHAVIOR: unauthenticated/anon callers or unpaired cursors return empty/NULL.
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
        a.created_by_clerk_id = (select auth.jwt()) ->> 'sub'
        or exists (select 1 from public.action_organizers ao
          where ao.action_id = a.id
            and ao.organizer_clerk_id = (select auth.jwt()) ->> 'sub')
        or exists (select 1 from public.action_conversation_members m
          where m.conversation_id = c.id
            and m.user_id = (select auth.jwt()) ->> 'sub')
        or exists (select 1 from public.action_registrations ar
          where ar.action_id = a.id
            and ar.user_id = (select auth.jwt()) ->> 'sub'
            and ar.registration_status = 'confirmed')
        or exists (select 1 from public.action_participants ap
          where ap.action_id = a.id
            and ap.user_id = (select auth.jwt()) ->> 'sub'
            and ap.participation_status = 'confirmed')
      )
  );
$$;

create or replace function public.list_authorized_action_discussions(
  p_before_updated_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50
)
returns jsonb
language sql security definer stable
set search_path = pg_catalog
as $$
  with params as (
    select least(greatest(coalesce(p_limit, 50), 1), 50) as page_size
  ),
  matched as (
    select
      c.id as conversation_id,
      c.updated_at,
      a.id,
      a.created_at,
      a.actor_name,
      a.organizer_name,
      a.organizer_type,
      a.action_date,
      a.location_label,
      a.status,
      a.published_at,
      a.volunteers_count,
      a.duration_minutes,
      a.event_start_time,
      a.event_end_time,
      a.action_timezone,
      a.event_start_at,
      nullif(pg_catalog.btrim(a.preparation_data ->> 'actionTitle'), '') as action_title
    from public.action_conversations c
    join public.actions a on a.id = c.action_id
    where (select auth.role()) = 'authenticated'
      and (select auth.jwt()) ->> 'sub' is not null
      and (p_before_updated_at is null) = (p_before_id is null)
      and private.can_view_action_conversation(c.id)
      and (
        (p_before_updated_at is null and p_before_id is null)
        or (c.updated_at, c.id) < (p_before_updated_at, p_before_id)
      )
    order by c.updated_at desc, c.id desc
    limit (select page_size + 1 from params)
  ),
  page as (
    select *
    from matched
    order by updated_at desc, conversation_id desc
    limit (select page_size from params)
  )
  select case
    when (p_before_updated_at is null) <> (p_before_id is null) then null
    else jsonb_build_object(
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'conversationId', conversation_id,
          'updatedAt', updated_at,
          'id', id,
          'createdAt', created_at,
          'actorName', actor_name,
          'associationName', organizer_name,
          'organizerType', organizer_type,
          'actionDate', action_date,
          'locationLabel', location_label,
          'status', status,
          'publishedAt', published_at,
          'volunteersCount', volunteers_count,
          'durationMinutes', duration_minutes,
          'eventStartTime', event_start_time,
          'eventEndTime', event_end_time,
          'actionTimezone', action_timezone,
          'eventStartAt', event_start_at,
          'actionTitle', action_title
        ) order by updated_at desc, conversation_id desc)
        from page
      ), '[]'::jsonb),
      'nextCursor', case
        when (select count(*) from matched) > (select page_size from params) then (
          select jsonb_build_object('updatedAt', updated_at, 'id', conversation_id)
          from page
          order by updated_at asc, conversation_id asc
          limit 1
        )
        else null
      end
    )
  end;
$$;

revoke all on function public.list_authorized_action_discussions(timestamptz, uuid, integer) from public, anon;
grant execute on function public.list_authorized_action_discussions(timestamptz, uuid, integer) to authenticated, service_role;
