-- PURPOSE: read source references for the existing authorized goal allocations.
-- No new allocation or editable physical quantity is stored.
-- CALLER: authenticated server using the service role.
create function public.read_environmental_goal_allocation_sources(k text,owner_id text,actor text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare result jsonb;
begin
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if (select count(*) from public.environmental_goal_allocations a join public.environmental_goals g on g.id=a.goal_id
      where g.owner_kind=k and g.owner_key=owner_id and a.quantity>0)>5000 then
    raise exception 'allocation_sources_limit' using errcode='22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'actionId',a.action_id,'metric',a.metric,
    'quantity',a.quantity,'createdAt',a.created_at) order by a.created_at,a.id),'[]'::jsonb) into result
    from public.environmental_goal_allocations a join public.environmental_goals g on g.id=a.goal_id
    where g.owner_kind=k and g.owner_key=owner_id and a.quantity>0;
  return result;
end $$;
revoke all on function public.read_environmental_goal_allocation_sources(text,text,text) from public,anon,authenticated;
grant execute on function public.read_environmental_goal_allocation_sources(text,text,text) to service_role;
