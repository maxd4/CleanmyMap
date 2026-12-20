-- Qualify the caller argument in the history projection, where the version
-- relation also contains an actor column.
create or replace function public.read_environmental_contribution_history(k text,owner_id text,actor text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare c public.environmental_contributions;
begin
  if k is null or owner_id is null or actor is null then raise exception 'access denied' using errcode='42501'; end if;
  perform private.environmental_goal_authorize(k,owner_id,actor);
  select * into c from public.environmental_contributions where id=p_id and owner_kind=k and owner_key=owner_id;
  if not found then raise exception 'contribution_forbidden' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('version',v.version,'at',v.created_at,
    'value',case when c.created_by=read_environmental_contribution_history.actor then v.snapshot->'value' else (v.snapshot->'value')-'evidence' end,
    'goalId',v.snapshot->'goalId','goalVersion',v.snapshot->'goalVersion') order by v.version)
    from public.environmental_contribution_versions v where v.contribution_id=p_id
      and v.snapshot->>'ownerKind'=k and v.snapshot->>'ownerKey'=owner_id),'[]'::jsonb);
end $$;
