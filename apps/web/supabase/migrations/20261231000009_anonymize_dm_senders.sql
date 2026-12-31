begin;

alter table public.app_messages
  add column sender_deleted_at timestamptz,
  add column deleted_sender_label text,
  add column deleted_sender_thread_id uuid;

alter table public.app_messages
  alter column sender_id drop not null;

alter table public.app_messages
  drop constraint app_messages_sender_id_fkey;

alter table public.app_messages
  add constraint app_messages_sender_id_fkey
    foreign key (sender_id) references public.profiles(id) on delete set null,
  add constraint app_messages_sender_anonymization_check
    check (sender_id is not null or sender_deleted_at is not null),
  add constraint app_messages_deleted_sender_label_length_check
    check (deleted_sender_label is null or char_length(deleted_sender_label) between 1 and 128),
  add constraint app_messages_deleted_sender_thread_channel_check
    check (deleted_sender_thread_id is null or channel_type = 'dm');

create index app_messages_deleted_sender_thread_cursor_idx
  on public.app_messages(deleted_sender_thread_id, created_at desc, id desc)
  where deleted_sender_thread_id is not null;

drop function public.list_my_dm_conversations();
create function public.list_my_dm_conversations()
returns table (
  peer_id text,
  peer_display_name text,
  peer_handle text,
  peer_avatar_url text,
  last_message_id uuid,
  last_message_content text,
  last_message_created_at timestamptz,
  last_message_sender_id text,
  last_message_direction text,
  unread_count bigint,
  deleted_sender_thread_id uuid,
  deleted_sender_label text
)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  with current_user_context as (
    select coalesce(auth.jwt() ->> 'sub', '') as user_id
  ),
  visible_dm_messages as (
    select
      m.*,
      case
        when m.deleted_sender_thread_id is not null
          then 'deleted:' || m.deleted_sender_thread_id::text
        when m.sender_id = c.user_id then 'peer:' || m.recipient_id
        else 'peer:' || m.sender_id
      end as conversation_key,
      case
        when m.deleted_sender_thread_id is not null then null
        when m.sender_id = c.user_id then m.recipient_id
        else m.sender_id
      end as conversation_peer_id
    from public.app_messages m
    cross join current_user_context c
    where m.channel_type = 'dm'
      and (m.sender_id = c.user_id or m.recipient_id = c.user_id)
  ),
  ranked_messages as (
    select
      m.*,
      max(m.deleted_sender_label) over (partition by m.conversation_key) as conversation_deleted_sender_label,
      row_number() over (
        partition by m.conversation_key
        order by m.created_at desc, m.id desc
      ) as message_rank
    from visible_dm_messages m
    where m.conversation_peer_id is not null or m.deleted_sender_thread_id is not null
  ),
  unread_messages as (
    select
      m.sender_id as conversation_peer_id,
      count(*)::bigint as unread_count
    from public.app_messages m
    cross join current_user_context c
    left join public.chat_dm_read_states r
      on r.user_id = c.user_id
      and r.peer_id = m.sender_id
    where m.channel_type = 'dm'
      and m.deleted_sender_thread_id is null
      and m.sender_id is not null
      and m.sender_id <> c.user_id
      and m.recipient_id = c.user_id
      and m.created_at > coalesce(r.last_read_at, '-infinity'::timestamptz)
    group by m.sender_id
  )
  select
    latest.conversation_peer_id as peer_id,
    case
      when latest.deleted_sender_thread_id is not null
        then coalesce(latest.conversation_deleted_sender_label, 'Utilisateur supprimé')
      else coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.handle), ''), 'Membre')
    end as peer_display_name,
    case when latest.deleted_sender_thread_id is null then coalesce(nullif(btrim(p.handle), ''), p.id) else null end as peer_handle,
    case when latest.deleted_sender_thread_id is null then p.avatar_url else null end as peer_avatar_url,
    latest.id as last_message_id,
    latest.content as last_message_content,
    latest.created_at as last_message_created_at,
    latest.sender_id as last_message_sender_id,
    case when latest.sender_id = c.user_id then 'sent' else 'received' end as last_message_direction,
    case
      when latest.deleted_sender_thread_id is not null then 0::bigint
      else coalesce(unread.unread_count, 0)::bigint
    end as unread_count,
    latest.deleted_sender_thread_id,
    case
      when latest.deleted_sender_thread_id is not null
        then coalesce(latest.conversation_deleted_sender_label, 'Utilisateur supprimé')
      else null
    end as deleted_sender_label
  from ranked_messages latest
  cross join current_user_context c
  left join public.profiles p on p.id = latest.conversation_peer_id
  left join unread_messages unread on unread.conversation_peer_id = latest.conversation_peer_id
  where latest.message_rank = 1
  order by latest.created_at desc, latest.id desc
$$;

revoke all on function public.list_my_dm_conversations() from public, anon;
grant execute on function public.list_my_dm_conversations() to authenticated, service_role;

commit;
