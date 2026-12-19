-- Preserve historical source rows while exposing their eligibility to balance projections.
-- Qualify PL/pgSQL variables to avoid collisions with query aliases.
create or replace function public.sync_environmental_goal_balance(
  k text, owner_id text, actor text, sources jsonb, command jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare ids uuid[]; supplied uuid[]; v_action uuid; v_source jsonb; current_source jsonb; decisions jsonb; m text; q bigint;
  g public.environmental_goals; v_event public.environmental_goal_events; prior record; amount bigint; remaining bigint;
  take bigint; alloc uuid; metric_name text; req uuid; payload jsonb; result jsonb;
begin
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if jsonb_typeof(sources) is distinct from 'array' or jsonb_array_length(sources)>500 then
    raise exception 'invalid_sources' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('goal:'||k||':'||owner_id,0));
  if k='personal' then ids:=public.list_my_collection_distribution_actions(actor);
  else ids:=public.list_collection_distribution_actions(actor,owner_id::uuid); end if;
  select coalesce(array_agg((x->>'actionId')::uuid order by (x->>'actionId')::uuid),'{}'::uuid[]) into supplied from jsonb_array_elements(sources) x;
  if ids is distinct from supplied then raise exception 'source_set_changed' using errcode='PT409'; end if;
  perform 1 from public.actions where id=any(ids) or id in (
    select action_id from public.environmental_goal_sources where owner_kind=k and owner_key=owner_id)
    order by id for update;
  perform 1 from public.action_participants where action_id=any(ids) order by action_id,id for share;
  -- Recheck after locks, including a concurrent change to the set.
  if (case when k='personal' then public.list_my_collection_distribution_actions(actor)
    else public.list_collection_distribution_actions(actor,owner_id::uuid) end) is distinct from ids then
    raise exception 'source_set_changed' using errcode='PT409'; end if;
  for v_source in select value from jsonb_array_elements(sources) loop
    v_action:=(v_source->>'actionId')::uuid;
    current_source:=private.collection_distribution_source(v_action);
    select coalesce(jsonb_object_agg(p.id::text,coalesce(d.revision,0)),'{}'::jsonb) into decisions
      from public.action_participants p left join lateral (
        select revision from public.action_collection_part_decisions d where d.participant_id=p.id order by revision desc limit 1
      ) d on true where p.action_id=v_action;
    if current_source->>'revision' is distinct from v_source->>'revision' or decisions is distinct from v_source->'decisions' then
      raise exception 'source_changed' using errcode='PT409'; end if;
    foreach m in array array['wasteKg','butts'] loop
      q:=(v_source->>m)::bigint;
      if q<0 then raise exception 'invalid_quantity' using errcode='22023'; end if;
      perform private.reconcile_environmental_goal_source(k,owner_id,v_action,m,q,
        md5((v_source->>'revision')||':'||(v_source->'decisions')::text),actor);
    end loop;
  end loop;
  for prior in select * from public.environmental_goal_sources where owner_kind=k and owner_key=owner_id and not(action_id=any(ids)) loop
    perform private.reconcile_environmental_goal_source(k,owner_id,prior.action_id,prior.metric,0,'ineligible',actor);
  end loop;
  if command is not null then
    req:=(command->>'requestId')::uuid; metric_name:=command->>'metric';
    if req is null or metric_name not in ('wasteKg','butts') or nullif(btrim(command->>'reason'),'') is null then
      raise exception 'invalid_command' using errcode='22023'; end if;
    payload:=command||jsonb_build_object('owner',owner_id,'kind',k);
    select * into v_event from public.environmental_goal_events x where x.actor=sync_environmental_goal_balance.actor and x.request_id=req;
    if found then
      if v_event.payload<>payload then raise exception 'request_reused' using errcode='23505'; end if;
    else
      select * into g from public.environmental_goals where id=(command->>'goalId')::uuid and owner_kind=k and owner_key=owner_id for update;
      if not found then raise exception 'goal_forbidden' using errcode='42501'; end if;
      if command->>'operation'='revoke' then
        select t.* into prior from public.environmental_goal_allocations t where t.id=(command->>'allocationId')::uuid
          and t.goal_id=g.id and t.metric=metric_name for update;
        if not found then raise exception 'allocation_forbidden' using errcode='42501'; end if;
        amount:=(command->>'quantity')::bigint;
        if amount is null or amount<=0 or amount>prior.quantity then raise exception 'invalid_quantity' using errcode='22023'; end if;
        update public.environmental_goal_allocations set quantity=quantity-amount where id=prior.id;
        insert into public.environmental_goal_events(goal_id,allocation_id,actor,request_id,operation,payload)
          values(g.id,prior.id,actor,req,'revoke',payload);
      elsif command->>'operation'='allocate' then
        if (select count(*) from public.environmental_goal_allocations t join public.environmental_goals z on z.id=t.goal_id
          where z.owner_kind=k and z.owner_key=owner_id)>=1000 then raise exception 'allocation_limit' using errcode='22023'; end if;
        select coalesce(sum(coalesce(s.quantity,0)-coalesce(t.used,0)),0) into remaining
          from public.environmental_goal_sources s left join (
            select a.action_id,a.metric,sum(a.quantity) used from public.environmental_goal_allocations a
              join public.environmental_goals z on z.id=a.goal_id where z.owner_kind=k and z.owner_key=owner_id
              group by a.action_id,a.metric
          ) t on t.action_id=s.action_id and t.metric=s.metric
          where s.owner_kind=k and s.owner_key=owner_id and s.metric=metric_name and s.quantity is not null;
        amount:=case when command->>'quantity'='all' then remaining else (command->>'quantity')::bigint end;
        if amount is null or amount<=0 or amount>remaining then raise exception 'balance_conflict' using errcode='PT409'; end if;
        remaining:=amount;
        for prior in select s.action_id,s.quantity-coalesce(t.used,0) available from public.environmental_goal_sources s
          left join (select a.action_id,sum(a.quantity) used from public.environmental_goal_allocations a
            join public.environmental_goals z on z.id=a.goal_id where z.owner_kind=k and z.owner_key=owner_id and a.metric=metric_name
            group by a.action_id) t on t.action_id=s.action_id
          where s.owner_kind=k and s.owner_key=owner_id and s.metric=metric_name and s.quantity>coalesce(t.used,0)
          order by s.action_id
        loop
          if (select count(*) from public.environmental_goal_allocations t join public.environmental_goals z on z.id=t.goal_id
            where z.owner_kind=k and z.owner_key=owner_id)>=1000 then raise exception 'allocation_limit' using errcode='22023'; end if;
          take:=least(remaining,prior.available);
          insert into public.environmental_goal_allocations(goal_id,action_id,metric,quantity) values(g.id,prior.action_id,metric_name,take) returning id into alloc;
          insert into public.environmental_goal_events(goal_id,allocation_id,actor,operation,payload)
            values(g.id,alloc,actor,'allocate_part',jsonb_build_object('quantity',take,'actionId',prior.action_id,'metric',metric_name));
          remaining:=remaining-take; exit when remaining=0;
        end loop;
        insert into public.environmental_goal_events(goal_id,actor,request_id,operation,payload) values(g.id,actor,req,'allocate',payload);
      else raise exception 'invalid_operation' using errcode='22023'; end if;
    end if;
  end if;
  select jsonb_build_object('goals',coalesce((select jsonb_agg(jsonb_build_object(
    'id',z.id,'version',z.current_version,'title',v.title,'targets',v.targets,'methodology',v.methodology,
    'source',v.source_ref-'snapshot',
    'published',coalesce(z.public_version=z.current_version,false),'progress',coalesce((select jsonb_object_agg(metric,total) from
      (select metric,sum(quantity) total from public.environmental_goal_allocations where goal_id=z.id group by metric) t),'{}'::jsonb),
    'allocations',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'metric',a.metric,'quantity',a.quantity) order by a.created_at desc)
      from public.environmental_goal_allocations a where a.goal_id=z.id),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(jsonb_build_object('operation',e.operation,'payload',e.payload,'at',e.created_at,
      'actor',case when e.operation<>'source_correction' then e.actor end) order by e.id desc)
      from (select * from public.environmental_goal_events where goal_id=z.id order by id desc limit 100) e),'[]'::jsonb)
    ) order by z.created_at desc) from public.environmental_goals z join public.environmental_goal_versions v
      on v.goal_id=z.id and v.version=z.current_version where z.owner_kind=k and z.owner_key=owner_id),'[]'::jsonb),
    'sources',coalesce((select jsonb_agg(jsonb_build_object('metric',metric,'quantity',quantity,'state',case when source_revision='ineligible' then 'ineligible' else 'active' end)) from public.environmental_goal_sources
      where owner_kind=k and owner_key=owner_id),'[]'::jsonb),
    'legacy',case when k='personal' then coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'organizations',
      (select jsonb_agg(l.organization_id order by l.organization_id) from public.personal_ai_organization_links l where l.declaration_id=d.id)))
      from public.personal_ai_declarations d where d.owner_clerk_id=actor and exists(
        select 1 from public.personal_ai_organization_links l where l.declaration_id=d.id)
      and (d.personal_visibility or (select count(*) from public.personal_ai_organization_links l where l.declaration_id=d.id)>1)),
      '[]'::jsonb) else '[]'::jsonb end) into result;
  return result;
end $$;


create or replace function public.refresh_environmental_goal_action(
  p_action uuid,p_actor text,p_org uuid,p_revision text,p_decisions jsonb,p_quantities jsonb)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare s jsonb; d jsonb; x record; q bigint; m text; key text;
begin
  perform 1 from public.actions where id=p_action for update;
  perform 1 from public.action_participants where action_id=p_action order by id for share;
  perform public.read_collection_distribution(p_action,p_actor,p_org,true);
  s:=private.collection_distribution_source(p_action);
  select coalesce(jsonb_object_agg(p.id::text,coalesce(x.revision,0)),'{}'::jsonb) into d
    from public.action_participants p left join lateral (
      select revision from public.action_collection_part_decisions where participant_id=p.id order by revision desc limit 1
    ) x on true where p.action_id=p_action;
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
