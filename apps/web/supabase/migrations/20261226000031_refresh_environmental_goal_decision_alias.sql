-- Keep the decision query alias distinct from the allocation loop record.
create or replace function public.refresh_environmental_goal_action(
  p_action uuid,p_actor text,p_org uuid,p_revision text,p_decisions jsonb,p_quantities jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare s jsonb; d jsonb; x record; q bigint; m text; key text;
begin
  perform 1 from public.actions where id=p_action for update;
  perform 1 from public.action_participants where action_id=p_action order by id for share;
  perform public.read_collection_distribution(p_action,p_actor,p_org,true);
  s:=private.collection_distribution_source(p_action);
  select coalesce(jsonb_object_agg(p.id::text,coalesce(latest_decision.revision,0)),'{}'::jsonb) into d
    from public.action_participants p left join lateral (
      select revision from public.action_collection_part_decisions where participant_id=p.id order by revision desc limit 1
    ) latest_decision on true where p.action_id=p_action;
  if s->>'revision' is distinct from p_revision or d is distinct from p_decisions then
    raise exception 'source_changed' using errcode='PT409'; end if;
  for x in select owner_kind,owner_key,metric from public.environmental_goal_sources
    where action_id=p_action and source_revision<>'ineligible' order by owner_kind,owner_key,metric loop
    key:=x.owner_kind||':'||x.owner_key; m:=x.metric;
    q:=case when coalesce((p_quantities->'known'->>m)::boolean,false)=false then null
      when p_quantities->'values'->key is null then 0 else (p_quantities->'values'->key->>m)::bigint end;
    if q<0 then raise exception 'invalid_quantity' using errcode='22023'; end if;
    perform private.reconcile_environmental_goal_source(x.owner_kind,x.owner_key,p_action,m,q,
      md5(p_revision||':'||d::text),p_actor);
  end loop;
end $$;
