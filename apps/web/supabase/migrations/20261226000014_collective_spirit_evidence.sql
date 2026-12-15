-- PURPOSE: bounded evidence discovery for the collective-spirit badge.
-- CALLER: trusted server after authenticating the participant.
-- AUTHORIZATION_BOUNDARY: actor is supplied by the server; service_role only.
-- FAILURE_BEHAVIOR: reject incomplete over-limit reads instead of invalidating awards.
-- SEARCH_PATH: pinned; no mutation or private data returned beyond the actor's evidence.
create function public.list_collective_spirit_evidence(p_actor text)
returns table(action_id uuid, decided_at timestamptz)
language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if nullif(btrim(p_actor),'') is null then raise exception 'actor_required' using errcode='42501'; end if;
  if (select count(*) from (
      select 1 from public.action_participants p join public.actions a on a.id=p.action_id
      where p.user_id=p_actor and p.participation_status='confirmed' and a.data_provenance='real'
        and a.status='approved' and a.action_phase='post_action_complete' and a.published_at is not null
        and a.moderation_visibility is distinct from 'hidden' limit 501
    ) bounded) > 500 then raise exception 'action_limit' using errcode='22023'; end if;
  return query
    select a.id, d.created_at from public.actions a
    join public.action_participants p on p.action_id=a.id and p.user_id=p_actor and p.participation_status='confirmed'
    join lateral (select x.decision,x.created_at,x.actor from public.action_collection_part_decisions x
      where x.participant_id=p.id order by x.revision desc limit 1) d on true
    where a.data_provenance='real' and a.status='approved' and a.action_phase='post_action_complete'
      and a.published_at is not null and a.moderation_visibility is distinct from 'hidden'
      and d.actor=p_actor and d.decision in ('collective','organization')
    order by d.created_at,a.id;
end $$;
revoke all on function public.list_collective_spirit_evidence(text) from public,anon,authenticated;
grant execute on function public.list_collective_spirit_evidence(text) to service_role;

-- The public projection contains no structure identifiers or participant data.
-- It is read on demand so corrections immediately change the recognition.
create function public.read_public_interstructure_cooperation(p_action uuid)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare a public.actions; n integer;
begin
  select * into a from public.actions where id=p_action;
  if not found or a.data_provenance is distinct from 'real' or a.status is distinct from 'approved'
    or a.action_phase is distinct from 'post_action_complete' or a.published_at is null
    or a.moderation_visibility='hidden' or coalesce(a.access_mode::text,'public')<>'public'
    or (a.review_state is not null and a.review_state::text not in ('not_required','approved'))
    or coalesce(a.action_context::text,'')='spogomi' then return null; end if;
  select count(distinct x->>'entryId') into n
    from jsonb_array_elements(private.collection_distribution_structures(a)) x
    where nullif(x->>'entryId','') is not null and x->>'entryId' not like 'action:%';
  return n>=2;
end $$;
revoke all on function public.read_public_interstructure_cooperation(uuid) from public,anon,authenticated;
grant execute on function public.read_public_interstructure_cooperation(uuid) to service_role;
