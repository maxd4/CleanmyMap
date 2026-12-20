-- PURPOSE: project exclusive AI sources without disclosing individual usage and
-- adopt footprint targets independently of illustrative collection quantities.
-- CALLER: authenticated server routes through service-role RPCs.
-- AUTHORIZATION_BOUNDARY: verified organization roles; no browser table access.
-- IDEMPOTENCY / ATOMICITY: existing goal and report locks and revision checks.
-- FAILURE_BEHAVIOR: reject uncertain ownership, conflicting scope or stale revisions.
-- SEARCH_PATH / GRANTS: fixed paths; private helpers are not callable by clients.

create function private.organization_ai_footprint(p_org uuid)
returns jsonb language sql stable security definer
set search_path=pg_catalog,public,private,pg_temp as $$
  with candidates as materialized (
    select d.* from public.personal_ai_declarations d
    join public.personal_ai_organization_links l on l.declaration_id=d.id
    where l.organization_id=p_org and d.status='ACTIVE' and not d.personal_visibility
      and (select count(*) from public.personal_ai_organization_links x where x.declaration_id=d.id)=1
    limit 1001
  ), summary as (
    select count(*) n,count(distinct owner_clerk_id) owners,
      count(distinct (methodology_version,factor_version)) methods,
      min(methodology_version) method_version,min(factor_version) factor_version,
      count(*) filter(where period_start_utc is null or period_end_utc is null) missing_period,
      min(period_start_utc) start_at,max(period_end_utc) end_at,
      count(*) filter(where jsonb_typeof(snapshot#>'{physicalTotals,operationalKgCo2e}')='number'
        and (snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric>=0) carbon_known,
      sum(case when jsonb_typeof(snapshot#>'{physicalTotals,operationalKgCo2e}')='number'
        and (snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric>=0
        then (snapshot#>>'{physicalTotals,operationalKgCo2e}')::numeric end) carbon,
      count(*) filter(where jsonb_typeof(snapshot#>'{physicalTotals,totalWaterLiters}')='number'
        and (snapshot#>>'{physicalTotals,totalWaterLiters}')::numeric>=0) water_known,
      sum(case when jsonb_typeof(snapshot#>'{physicalTotals,totalWaterLiters}')='number'
        and (snapshot#>>'{physicalTotals,totalWaterLiters}')::numeric>=0
        then (snapshot#>>'{physicalTotals,totalWaterLiters}')::numeric end) water
    from candidates
  ), conflicts as (
    select exists(select 1 from candidates a join candidates b on a.id<b.id
      where (
        (a.source_identity_hash is not null and a.source_identity_hash=b.source_identity_hash)
        or (((a.declaration->>'source' in ('PROVIDER_DASHBOARD','PROVIDER_EXPORT') and a.declaration->>'granularity'='AGGREGATE')
          or (b.declaration->>'source' in ('PROVIDER_DASHBOARD','PROVIDER_EXPORT') and b.declaration->>'granularity'='AGGREGATE'))
          and public.personal_ai_declarations_may_overlap(
            a.declaration->>'provider',a.period_start_utc,a.period_end_utc,a.declaration,a.source_scope,
            b.declaration->>'provider',b.period_start_utc,b.period_end_utc,b.declaration,b.source_scope))
      )) ambiguous
  )
  select jsonb_build_object('footprintContract','organization-ai-footprint-v2','source','authorized_declarations',
    'status',case when n>1000 or owners<3 or ambiguous or methods<>1 then 'UNAVAILABLE' else 'DERIVED' end,
    'carbonKg',case when n<=1000 and owners>=3 and not ambiguous and methods=1 and carbon_known=n then carbon end,
    'waterLiters',case when n<=1000 and owners>=3 and not ambiguous and methods=1 and water_known=n then water end,
    'methodVersion',case when n<=1000 and owners>=3 and not ambiguous and methods=1 then method_version end,
    'factorVersion',case when n<=1000 and owners>=3 and not ambiguous and methods=1 then factor_version end,
    'periodStart',case when n<=1000 and owners>=3 and not ambiguous and methods=1 and missing_period=0 then start_at end,
    'periodEnd',case when n<=1000 and owners>=3 and not ambiguous and methods=1 and missing_period=0 then end_at end,
    'wasteTargetKg',null,'buttsTarget',null,'personHoursTarget',null,'financialTargetEur',null,
    'realized',null,'paidEur',null)
  from summary cross join conflicts
$$;
revoke all on function private.organization_ai_footprint(uuid) from public,anon,authenticated,service_role;

-- Private release metadata on the existing report version, never returned by
-- report readers. Compare each release with all earlier releases to prevent
-- isolating one or two contributors by subtraction.
alter table public.organization_environmental_report_versions add column privacy_cohort jsonb;
create function private.organization_ai_cohort(p_org uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  with entries as materialized (
    select d.* from public.personal_ai_declarations d join public.personal_ai_organization_links l on l.declaration_id=d.id
    where l.organization_id=p_org and d.status='ACTIVE' and not d.personal_visibility
      and (select count(*) from public.personal_ai_organization_links x where x.declaration_id=d.id)=1
    limit 1001
  ), owners as (
    select md5(owner_clerk_id) owner_key,md5(jsonb_agg(jsonb_build_array(id,snapshot,methodology_version,
      factor_version,period_start_utc,period_end_utc) order by id)::text) fingerprint
    from entries group by owner_clerk_id
  )
  select coalesce(jsonb_object_agg(owner_key,fingerprint),'{}'::jsonb) from owners
$$;
revoke all on function private.organization_ai_cohort(uuid) from public,anon,authenticated,service_role;

-- Only aggregate data leaves this RPC. A site-scoped manager cannot read the
-- organization-wide footprint, even if their role is named manager.
create function public.read_organization_ai_footprint(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,private,pg_temp as $$
begin
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager')
    or not exists(select 1 from public.organization_memberships m where m.organization_id=p_org
      and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null) then
    raise exception 'organization_forbidden' using errcode='42501'; end if;
  return private.organization_ai_footprint(p_org);
end $$;
revoke all on function public.read_organization_ai_footprint(uuid,text) from public,anon,authenticated;
grant execute on function public.read_organization_ai_footprint(uuid,text) to service_role;

-- The original scoped reader returned individual snapshots to managers.
-- Retire its server grant; organization readers use the aggregate RPC above.
revoke all on function public.read_personal_ai_scoped(text,uuid) from public,anon,authenticated,service_role;

create or replace function public.write_organization_environmental_report(
  p_org uuid,p_actor text,p_report uuid,p_title text,p_source text,p_publish boolean,p_expected integer)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare result uuid; v integer; aggregate_data jsonb; cohort jsonb; prior record; changed integer;
begin
  perform public.organization_lock_enabled(p_org);
  perform 1 from public.organization_memberships m where m.organization_id=p_org
    and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null for share;
  if not found then raise exception 'organization_forbidden' using errcode='42501'; end if;
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager')
    or not exists(select 1 from public.organization_memberships m where m.organization_id=p_org
      and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null) then
    raise exception 'organization_forbidden' using errcode='42501'; end if;
  if p_source<>'authorized_declarations' then
    return public.write_organization_environmental_report_legacy(p_org,p_actor,p_report,p_title,p_source,p_publish,p_expected);
  end if;
  -- Both stable projections must use the same statement snapshot, including
  -- when an author withdraws consent concurrently.
  select private.organization_ai_footprint(p_org),private.organization_ai_cohort(p_org)
    into aggregate_data,cohort;
  if aggregate_data->>'status'='DERIVED' then
    if exists(select 1 from public.organization_environmental_report_versions v
      join public.organization_environmental_reports r on r.id=v.report_id
      where r.organization_id=p_org and v.source='authorized_declarations' and v.privacy_cohort is null) then
      raise exception 'historical_release_cohort_unknown' using errcode='23514'; end if;
    for prior in select v.privacy_cohort from public.organization_environmental_report_versions v
      join public.organization_environmental_reports r on r.id=v.report_id
      where r.organization_id=p_org and v.privacy_cohort is not null
    loop
      select count(*) into changed from (
        select key from jsonb_each(cohort) union select key from jsonb_each(prior.privacy_cohort)
      ) keys where cohort->keys.key is distinct from prior.privacy_cohort->keys.key;
      if changed between 1 and 2 then
        raise exception 'insufficient_release_cohort' using errcode='23514'; end if;
    end loop;
  end if;
  if p_publish and aggregate_data->>'status'<>'DERIVED' then
    raise exception 'insufficient_aggregate_evidence' using errcode='23514'; end if;
  result:=public.write_organization_environmental_report_legacy(p_org,p_actor,p_report,p_title,p_source,false,p_expected);
  select max(version) into v from public.organization_environmental_report_versions where report_id=result;
  update public.organization_environmental_report_versions set aggregate=aggregate_data,privacy_cohort=cohort,
    public_eligible=(aggregate_data->>'status'='DERIVED') where report_id=result and version=v;
  if p_publish then update public.organization_environmental_reports set published_version=v where id=result; end if;
  return result;
end $$;
revoke all on function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer)
  from public,anon,authenticated;
grant execute on function public.write_organization_environmental_report(uuid,text,uuid,text,text,boolean,integer) to service_role;

-- Repeated live queries would disclose changes to individual usage. Return
-- only a previously checked immutable release.
create or replace function public.read_organization_ai_footprint(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare result jsonb; released_cohort jsonb;
begin
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager')
    or not exists(select 1 from public.organization_memberships m where m.organization_id=p_org
      and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null) then
    raise exception 'organization_forbidden' using errcode='42501'; end if;
  select v.aggregate,v.privacy_cohort into result,released_cohort from public.organization_environmental_report_versions v
    join public.organization_environmental_reports r on r.id=v.report_id
    where r.organization_id=p_org and v.source='authorized_declarations' and v.privacy_cohort is not null
    order by v.created_at desc,v.version desc limit 1;
  if released_cohort is distinct from private.organization_ai_cohort(p_org) then result:=null; end if;
  return coalesce(result,jsonb_build_object('status','UNAVAILABLE','carbonKg',null,'waterLiters',null,
    'periodStart',null,'periodEnd',null));
end $$;

-- Organization goal sources never return an individual snapshot to a manager.
create or replace function private.environmental_goal_source(
  k text,owner_id text,actor text,kind text,source_id uuid,p_version integer)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare result jsonb;
begin
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if kind='declaration' then
    select jsonb_build_object('snapshot',d.snapshot,'method',d.methodology_version,'factor',d.factor_version,
      'start',d.period_start_utc,'end',d.period_end_utc)
    into result from public.personal_ai_declarations d where d.id=source_id
      and d.owner_clerk_id=actor
      and private.personal_ai_declaration_exclusively_owned_by(d,k,owner_id,actor);
  elsif kind='report' and k='organization' then
    select jsonb_build_object('aggregate',v.aggregate,'version',v.version,'source',v.source)
    into result from public.organization_environmental_reports r
    join public.organization_environmental_report_versions v on v.report_id=r.id
    where r.id=source_id and r.organization_id::text=owner_id and v.version=p_version
      and ((v.source='authorized_declarations' and v.aggregate->>'footprintContract'='organization-ai-footprint-v2'
        and v.aggregate->>'status'='DERIVED') or v.source='cleanmymap_2027');
  end if;
  if result is null then raise exception 'source_forbidden' using errcode='42501'; end if;
  return jsonb_build_object('data',result,'fingerprint',md5(result::text));
end $$;
revoke all on function private.environmental_goal_source(text,text,text,text,uuid,integer)
  from public,anon,authenticated,service_role;

-- A scientific revision is an immutable alternative to the original snapshot.
-- It belongs to the source author and never changes the declaration itself.
create function private.environmental_goal_source_revision(
  k text,owner_id text,actor text,kind text,source_id uuid,p_version integer,p_revision uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,private,pg_temp as $$
declare base jsonb; revision public.personal_ai_scientific_revisions; data jsonb;
begin
  base:=private.environmental_goal_source(k,owner_id,actor,kind,source_id,p_version);
  if p_revision is null then return base; end if;
  if k<>'personal' or kind<>'declaration' then
    raise exception 'source_forbidden' using errcode='42501'; end if;
  select * into revision from public.personal_ai_scientific_revisions r
    where r.id=p_revision and r.declaration_id=source_id and r.owner_clerk_id=actor;
  if not found then raise exception 'source_forbidden' using errcode='42501'; end if;
  data:=(base->'data')||jsonb_build_object('snapshot',revision.revised_snapshot,
    'method',revision.methodology_version,'factor',revision.factor_version,'revisionId',revision.id);
  return jsonb_build_object('data',data,'fingerprint',md5(data::text));
end $$;
revoke all on function private.environmental_goal_source_revision(text,text,text,text,uuid,integer,uuid)
  from public,anon,authenticated,service_role;
create function public.read_environmental_goal_revision(k text,owner_id text,actor text,kind text,
  source_id uuid,p_version integer,p_revision uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
  select private.environmental_goal_source_revision(k,owner_id,actor,kind,source_id,p_version,p_revision)
$$;
revoke all on function public.read_environmental_goal_revision(text,text,text,text,uuid,integer,uuid)
  from public,anon,authenticated;
grant execute on function public.read_environmental_goal_revision(text,text,text,text,uuid,integer,uuid) to service_role;

create or replace function private.environmental_goal_authorize(k text,owner_id text,actor text)
returns void language plpgsql stable security definer
set search_path=pg_catalog,public,pg_temp as $$
begin
  if nullif(btrim(actor),'') is null or k is null or k not in ('personal','organization')
    or (k='personal' and owner_id is distinct from actor) then
    raise exception 'goal_forbidden' using errcode='42501'; end if;
  if k='organization' and (not exists(select 1 from public.organizations
    where id::text=owner_id and disabled_at is null)
    or coalesce(public.organization_actor_role(owner_id::uuid,actor),'') not in ('owner','manager')
    or not exists(select 1 from public.organization_memberships m where m.organization_id::text=owner_id
      and m.clerk_user_id=actor and m.state='active' and m.site_id is null)) then
    raise exception 'goal_forbidden' using errcode='42501'; end if;
end $$;
revoke all on function private.environmental_goal_authorize(text,text,text)
  from public,anon,authenticated,service_role;

create function private.lock_environmental_goal_scope(k text,owner_id text,actor text)
returns void language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
begin
  if k='organization' then
    perform public.organization_lock_enabled(owner_id::uuid);
    perform 1 from public.organization_memberships m where m.organization_id=owner_id::uuid
      and m.clerk_user_id=actor and m.state='active' and m.site_id is null for share;
    if not found then raise exception 'goal_forbidden' using errcode='42501'; end if;
  end if;
  perform private.environmental_goal_authorize(k,owner_id,actor);
end $$;
revoke all on function private.lock_environmental_goal_scope(text,text,text) from public,anon,authenticated,service_role;

-- Existing goal owner, with source-checked footprint targets and preserved legacy versions.
create or replace function public.adopt_environmental_goal(
  k text,
  owner_id text,
  actor text,
  request_id uuid,
  goal uuid,
  expected integer,
  title text,
  targets jsonb,
  methodology jsonb,
  source_ref jsonb,
  reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
#variable_conflict use_variable
declare
  g public.environmental_goals;
  v integer;
  e public.environmental_goal_events;
  result uuid;
  payload jsonb := jsonb_build_object(
    'goal', goal,
    'expected', expected,
    'title', title,
    'targets', targets,
    'methodology', methodology,
    'source', source_ref,
    'reason', reason,
    'owner', owner_id,
    'kind', k
  );
begin
  perform private.lock_environmental_goal_scope(k, owner_id, actor);
  if request_id is null
    or nullif(btrim(reason), '') is null
    or jsonb_typeof(targets) is distinct from 'object'
    or jsonb_typeof(methodology) is distinct from 'object'
    or jsonb_typeof(source_ref) is distinct from 'object'
    or length(btrim(title)) not between 1 and 120 then
    raise exception 'invalid_goal' using errcode = '22023';
  end if;
  if targets->>'contract' = 'ai-environmental-goal-v2' then
    if targets - array['contract','scope','carbonKg','waterLiters']::text[] <> '{}'::jsonb
      or targets->>'scope' not in ('operational','partial_lca') or targets->>'scope' is null
      or jsonb_typeof(targets->'carbonKg') is distinct from 'number'
      or (targets->>'carbonKg')::numeric < 0
      or coalesce(jsonb_typeof(targets->'waterLiters'),'null') not in ('number','null') then
      raise exception 'invalid_targets' using errcode='22023'; end if;
    if (targets->>'waterLiters')::numeric < 0 then raise exception 'invalid_targets' using errcode='22023'; end if;
  else
    -- Historical clients retain their original contract during rollout.
    if jsonb_typeof(targets->'wasteKg') is distinct from 'number' or jsonb_typeof(targets->'butts') is distinct from 'number'
      or (targets->>'wasteKg')::numeric<0 or (targets->>'butts')::numeric<0
      or (targets->>'wasteKg')::numeric<>trunc((targets->>'wasteKg')::numeric)
      or (targets->>'butts')::numeric<>trunc((targets->>'butts')::numeric) then
      raise exception 'invalid_targets' using errcode='22023'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('goal:' || k || ':' || owner_id, 0));
  select *
  into e
  from public.environmental_goal_events x
  where x.actor = adopt_environmental_goal.actor
    and x.request_id = adopt_environmental_goal.request_id;
  if found then
    if e.payload <> payload then
      raise exception 'request_reused' using errcode = '23505';
    end if;
    return e.goal_id;
  end if;

  if source_ref->>'kind' = 'declaration' then
    perform 1 from public.personal_ai_declarations where id = (source_ref->>'id')::uuid for share;
  elsif source_ref->>'kind' = 'report' then
    perform 1 from public.organization_environmental_reports where id = (source_ref->>'id')::uuid for share;
  end if;

  if source_ref->>'fingerprint' is distinct from (
    private.environmental_goal_source_revision(
      k,
      owner_id,
      actor,
      source_ref->>'kind',
      (source_ref->>'id')::uuid,
      (source_ref->>'version')::integer,
      (source_ref->>'revisionId')::uuid
    )->>'fingerprint'
  ) then
    raise exception 'source_changed' using errcode = 'PT409';
  end if;

  if targets->>'contract'='ai-environmental-goal-v2' then
    if k='organization' and source_ref->>'kind'<>'report' then
      raise exception 'source_forbidden' using errcode='42501'; end if;
    if source_ref->>'kind'='declaration' then
      if targets->>'carbonKg' is null or (targets->>'carbonKg')::numeric is distinct from
        (case when targets->>'scope'='operational' then
          (private.environmental_goal_source_revision(k,owner_id,actor,'declaration',(source_ref->>'id')::uuid,null,(source_ref->>'revisionId')::uuid)#>>'{data,snapshot,physicalTotals,operationalKgCo2e}')::numeric
        else (private.environmental_goal_source_revision(k,owner_id,actor,'declaration',(source_ref->>'id')::uuid,null,(source_ref->>'revisionId')::uuid)#>>'{data,snapshot,physicalTotals,partialLcaKgCo2e}')::numeric end)
        or (targets->>'waterLiters')::numeric is distinct from
        (case when targets->>'scope'='operational' then
          (private.environmental_goal_source_revision(k,owner_id,actor,'declaration',(source_ref->>'id')::uuid,null,(source_ref->>'revisionId')::uuid)#>>'{data,snapshot,physicalTotals,totalWaterLiters}')::numeric end) then
        raise exception 'target_source_mismatch' using errcode='22023'; end if;
    elsif source_ref->>'kind'='report' then
      if (private.environmental_goal_source_revision(k,owner_id,actor,'report',(source_ref->>'id')::uuid,(source_ref->>'version')::integer,(source_ref->>'revisionId')::uuid)
          #>>'{data,aggregate,footprintContract}') is distinct from 'organization-ai-footprint-v2'
        or targets->>'scope'<>'operational' or (targets->>'carbonKg')::numeric is distinct from
        (private.environmental_goal_source_revision(k,owner_id,actor,'report',(source_ref->>'id')::uuid,(source_ref->>'version')::integer,(source_ref->>'revisionId')::uuid)#>>'{data,aggregate,carbonKg}')::numeric
        or (targets->>'waterLiters')::numeric is distinct from
        (private.environmental_goal_source_revision(k,owner_id,actor,'report',(source_ref->>'id')::uuid,(source_ref->>'version')::integer,(source_ref->>'revisionId')::uuid)#>>'{data,aggregate,waterLiters}')::numeric then
        raise exception 'target_source_mismatch' using errcode='22023'; end if;
    end if;
  end if;

  if exists (
    select 1
    from public.environmental_goals z
    join public.environmental_goal_versions ver
      on ver.goal_id = z.id
     and ver.version = z.current_version
    where z.effective and z.owner_kind = k
      and z.owner_key = owner_id
      and z.id is distinct from goal
      and ver.source_ref->>'kind' = source_ref->>'kind'
      and ver.source_ref->>'id' = source_ref->>'id'
  ) then
    raise exception 'plan_already_adopted' using errcode = '23505';
  end if;

  if k='organization' and targets->>'contract'='ai-environmental-goal-v2' and exists(
    select 1 from public.environmental_goals z join public.environmental_goal_versions v
      on v.goal_id=z.id and v.version=z.current_version
    where z.effective and z.owner_kind=k and z.owner_key=owner_id and z.id is distinct from goal
      and v.targets->>'contract'='ai-environmental-goal-v2' and v.targets->>'scope'=targets->>'scope'
  ) then raise exception 'plan_already_adopted' using errcode='23505'; end if;

  if source_ref->>'kind' = 'declaration' then
    if not exists (
      select 1
      from public.personal_ai_declarations d
      where d.id = (source_ref->>'id')::uuid
        and private.personal_ai_declaration_exclusively_owned_by(d, k, owner_id, actor)
    ) then
      raise exception 'source_forbidden' using errcode = '42501';
    end if;
  elsif source_ref->>'kind' = 'report' then
    if k <> 'organization' or not exists (
      select 1
      from public.organization_environmental_reports r
      join public.organization_environmental_report_versions v on v.report_id = r.id
      where r.id = (source_ref->>'id')::uuid
        and r.organization_id::text = owner_id
        and v.version = (source_ref->>'version')::integer
    ) then
      raise exception 'source_forbidden' using errcode = '42501';
    end if;
  else
    raise exception 'invalid_source' using errcode = '22023';
  end if;

  if goal is null then
    if expected is not null then
      raise exception 'invalid_revision' using errcode = '22023';
    end if;
    if (select count(*) from public.environmental_goals where owner_kind = k and owner_key = owner_id) >= 100 then
      raise exception 'goal_limit' using errcode = '22023';
    end if;
    result := gen_random_uuid();
    v := 1;
    insert into public.environmental_goals
    values (result, k, owner_id, case when k = 'organization' then owner_id::uuid end, v, null, actor, now());
  else
    select *
    into g
    from public.environmental_goals x
    where x.id = goal
      and x.owner_kind = k
      and x.owner_key = owner_id
    for update;
    if not found then
      raise exception 'goal_forbidden' using errcode = '42501';
    end if;
    if g.current_version is distinct from expected then
      raise exception 'revision_conflict' using errcode = 'PT409';
    end if;
    result := goal;
    v := g.current_version + 1;
    update public.environmental_goals
    set current_version = v,
        public_version = null, effective=true
    where id = goal;
  end if;

  insert into public.environmental_goal_versions(goal_id, version, title, targets, methodology, source_ref, actor, reason)
  values (
    result,
    v,
    title,
    targets,
    methodology,
    source_ref || jsonb_build_object(
      'snapshot',
      private.environmental_goal_source_revision(
        k,
        owner_id,
        actor,
        source_ref->>'kind',
        (source_ref->>'id')::uuid,
        (source_ref->>'version')::integer,
        (source_ref->>'revisionId')::uuid
      )->'data'
    ),
    actor,
    reason
  );
  insert into public.environmental_goal_events(goal_id, actor, request_id, operation, payload)
  values (result, actor, request_id, 'adopt', payload);
  return result;
end;
$$;

-- A changed beneficiary or excluded declaration retires the old effective plan.
-- Historical versions and their source snapshots remain available to their owner.
alter table public.environmental_goals add column effective boolean not null default true;
-- Historical organization goals based on individual declarations are hidden
-- by the readers. Preserve their stored versions without a bulk data update.
alter table public.environmental_goals add constraint retired_goal_unpublished check(effective or public_version is null);
create function private.guard_individual_goal_publication()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if new.owner_kind='organization' and new.public_version is not null and exists(
    select 1 from public.environmental_goal_versions v where v.goal_id=new.id
      and v.version=new.public_version and v.source_ref->>'kind'='declaration') then
    raise exception 'individual_source_private' using errcode='42501'; end if;
  return new;
end $$;
revoke all on function private.guard_individual_goal_publication() from public,anon,authenticated,service_role;
create trigger guard_individual_goal_publication before update of public_version on public.environmental_goals
  for each row execute function private.guard_individual_goal_publication();
create function private.retire_changed_ai_goal()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare declaration_id uuid; affected record;
begin
  if tg_table_name='personal_ai_organization_links' then
    if tg_op='DELETE' then declaration_id:=old.declaration_id; else declaration_id:=new.declaration_id; end if;
  else
    if tg_op='DELETE' then declaration_id:=old.id; else declaration_id:=new.id; end if;
  end if;
  for affected in select g.id,g.created_by from public.environmental_goals g
    join public.environmental_goal_versions v on v.goal_id=g.id and v.version=g.current_version
    where g.effective and v.source_ref->>'kind'='declaration' and v.source_ref->>'id'=declaration_id::text
      and not exists(select 1 from public.personal_ai_declarations d where d.id=declaration_id
        and private.personal_ai_declaration_exclusively_owned_by(d,g.owner_kind,g.owner_key,g.created_by))
  loop
    update public.environmental_goals set effective=false,public_version=null where id=affected.id;
    insert into public.environmental_goal_events(goal_id,actor,operation,payload)
      values(affected.id,affected.created_by,'source_ineligible',jsonb_build_object('reason','Source ownership or status changed'));
  end loop;
  return null;
end $$;
revoke all on function private.retire_changed_ai_goal() from public,anon,authenticated,service_role;
create trigger retire_ai_goal_on_declaration after update of status,personal_visibility or delete on public.personal_ai_declarations
  for each row execute function private.retire_changed_ai_goal();
create trigger retire_ai_goal_on_link after insert or update or delete on public.personal_ai_organization_links
  for each row execute function private.retire_changed_ai_goal();

create function private.guard_footprint_goal_allocation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_op='UPDATE' and new.quantity<=old.quantity then return new; end if;
  if exists(select 1 from public.environmental_goals g join public.environmental_goal_versions v
    on v.goal_id=g.id and v.version=g.current_version where g.id=new.goal_id
      and (not g.effective or v.targets->>'contract'='ai-environmental-goal-v2'
        or (g.owner_kind='organization' and v.source_ref->>'kind'='declaration'))) then
    raise exception 'physical_quantities_are_scenarios' using errcode='22023'; end if;
  return new;
end $$;
create trigger guard_footprint_goal_allocation before insert or update of quantity on public.environmental_goal_allocations
  for each row execute function private.guard_footprint_goal_allocation();
revoke all on function private.guard_footprint_goal_allocation() from public,anon,authenticated,service_role;

-- Reassignment belongs to the source author and requires the destination's
-- current mandate. No new declaration or scientific snapshot is created.
create function public.reassign_personal_ai_beneficiary(p_actor text,p_declaration uuid,p_expected uuid,p_org uuid,p_reason text)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare d public.personal_ai_declarations; previous uuid; n integer;
begin
  if nullif(btrim(p_actor),'') is null or nullif(btrim(p_reason),'') is null or length(p_reason)>500 then
    raise exception 'invalid_reassignment' using errcode='22023'; end if;
  if p_org is not null then
    perform public.organization_lock_enabled(p_org);
    perform 1 from public.organization_memberships m where m.organization_id=p_org
      and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null for share;
    if not found or public.organization_actor_role(p_org,p_actor) is null then
      raise exception 'organization_forbidden' using errcode='42501'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor,0));
  select * into d from public.personal_ai_declarations where id=p_declaration and owner_clerk_id=p_actor for update;
  if not found then raise exception 'declaration_forbidden' using errcode='42501'; end if;
  select count(*),min(organization_id::text)::uuid into n,previous from public.personal_ai_organization_links where declaration_id=d.id;
  if n>1 or (n=1 and d.personal_visibility) or (n=0 and not d.personal_visibility) then
    raise exception 'legacy_ownership_unresolved' using errcode='PT409'; end if;
  if previous is not distinct from p_org then return false; end if;
  if previous is distinct from p_expected then raise exception 'beneficiary_changed' using errcode='PT409'; end if;
  insert into public.personal_ai_owner_resolution_audit(declaration_id,actor,previous_links,chosen_org,reason)
    values(d.id,p_actor,case when previous is null then '[]'::jsonb else jsonb_build_array(previous) end,p_org,p_reason);
  delete from public.personal_ai_organization_links where declaration_id=d.id;
  update public.personal_ai_declarations set personal_visibility=(p_org is null) where id=d.id;
  if p_org is not null then insert into public.personal_ai_organization_links values(d.id,p_org,p_actor); end if;
  return true;
end $$;
revoke all on function public.reassign_personal_ai_beneficiary(text,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reassign_personal_ai_beneficiary(text,uuid,uuid,uuid,text) to service_role;

-- Keep the existing balance and public readers aligned with retired goals.
create or replace function public.sync_environmental_goal_balance(
  k text, owner_id text, actor text, sources jsonb, command jsonb default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare ids uuid[]; supplied uuid[]; v_action uuid; v_source jsonb; current_source jsonb; decisions jsonb; m text; q bigint;
  g public.environmental_goals; v_event public.environmental_goal_events; prior record; amount bigint; remaining bigint;
  take bigint; alloc uuid; metric_name text; req uuid; payload jsonb; result jsonb;
begin
  perform private.lock_environmental_goal_scope(k,owner_id,actor);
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
      if not g.effective then raise exception 'goal_ineligible' using errcode='PT409'; end if;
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
    'id',z.id,'effective',z.effective,'version',z.current_version,'title',v.title,'targets',v.targets,'methodology',v.methodology,
    'source',case when k='organization' and v.source_ref->>'kind'='declaration' then null else v.source_ref-'snapshot' end,
    'published',coalesce(z.public_version=z.current_version,false),'progress',coalesce((select jsonb_object_agg(metric,total) from
      (select metric,sum(quantity) total from public.environmental_goal_allocations where goal_id=z.id group by metric) t),'{}'::jsonb),
    'allocations',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'metric',a.metric,'quantity',a.quantity) order by a.created_at desc)
      from public.environmental_goal_allocations a where a.goal_id=z.id),'[]'::jsonb),
    'events',coalesce((select jsonb_agg(jsonb_build_object('operation',e.operation,'payload',case when k='organization' then e.payload-'source' else e.payload end,'at',e.created_at,
      'actor',case when e.operation<>'source_correction' then e.actor end) order by e.id desc)
      from (select * from public.environmental_goal_events where goal_id=z.id order by id desc limit 100) e),'[]'::jsonb)
    ) order by z.created_at desc) from public.environmental_goals z join public.environmental_goal_versions v
      on v.goal_id=z.id and v.version=z.current_version where z.owner_kind=k and z.owner_key=owner_id
        and not (z.owner_kind='organization' and v.source_ref->>'kind'='declaration')),'[]'::jsonb),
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

create or replace function public.read_public_environmental_goals(p_org uuid default null,p_entry text default null)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
  select coalesce(jsonb_agg(x order by x->>'title'),'[]'::jsonb) from (
    select jsonb_build_object('id',g.id,'organizationId',g.organization_id,'version',g.public_version,
      'title',v.title,'targets',(v.targets-'carbonKg')||jsonb_build_object('carbonKg',null),
      'methodology',jsonb_build_object('collection',v.methodology->>'collection'),
      'progress',case when exists(
        select 1 from public.environmental_goal_allocations a
        left join public.environmental_goal_sources s on s.owner_kind=g.owner_kind and s.owner_key=g.owner_key
          and s.action_id=a.action_id and s.metric=a.metric
        where a.goal_id=g.id and a.quantity>0 and (s.source_revision is null or not private.environmental_goal_source_current(a.action_id,s.source_revision))
      ) then null else coalesce((select jsonb_object_agg(metric,total) from (
        select metric,sum(quantity) total from public.environmental_goal_allocations where goal_id=g.id group by metric
      ) totals),'{}'::jsonb) end) x
    from public.environmental_goals g join public.environmental_goal_versions v on v.goal_id=g.id and v.version=g.public_version
    join public.organizations o on o.id=g.organization_id and o.disabled_at is null
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id and e.publication_status='accepted'
    join public.partner_onboarding_requests p on p.id=e.source_request_id and p.status='accepted'
    where g.effective and v.source_ref->>'kind' is distinct from 'declaration'
      and (p_org is null or o.id=p_org) and (p_entry is null or e.id=p_entry)
    order by g.created_at desc limit 100
  ) q
$$;

-- Organization-wide writes require an organization-wide mandate.
create or replace function public.save_personal_ai_scoped(p_actor text,p_request_id uuid,p_request jsonb,
  p_declaration jsonb,p_quick jsonb,p_snapshot jsonb,p_method text,p_factor text,
  p_personal boolean,p_organizations uuid[])
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare result uuid; org uuid; previous uuid;
begin
  if p_personal is null or p_organizations is null or cardinality(p_organizations)>1
    or p_personal is distinct from (cardinality(p_organizations)=0) then
    raise exception 'exclusive_owner_required' using errcode='22023'; end if;
  if cardinality(p_organizations)=1 then
    org:=p_organizations[1];
    if not exists(select 1 from public.organization_memberships m where m.organization_id=org
      and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null) then
      raise exception 'organization_forbidden' using errcode='42501'; end if;
    perform public.organization_lock_enabled(org);
    perform 1 from public.organization_memberships where organization_id=org and clerk_user_id=p_actor and state='active' and site_id is null for share;
    if not found or public.organization_actor_role(org,p_actor) is null or not exists(
      select 1 from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
      join public.partner_onboarding_requests p on p.id=e.source_request_id where o.id=org
      and e.publication_status='accepted' and p.status='accepted' and p.organization_type in ('entreprise','commerce','association')) then
      raise exception 'organization_forbidden' using errcode='42501'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor,0));
  select declaration_id into previous from public.personal_ai_link_requests
    where owner_clerk_id=p_actor and request_id=p_request_id;
  -- The existing writer retains period, overlap, provenance and idempotency checks.
  result:=public.save_personal_ai_scoped_legacy(p_actor,p_request_id,p_request,p_declaration,
    p_quick,p_snapshot,p_method,p_factor,true,'{}'::uuid[]);
  -- A replay must never restore a link that was subsequently revoked.
  if previous is not null then return result; end if;
  if org is not null then
    update public.personal_ai_declarations set personal_visibility=false where id=result;
    insert into public.personal_ai_organization_links values(result,org,p_actor) on conflict do nothing;
  end if;
  return result;
end $$;

create or replace function public.list_personal_ai_destinations(p_actor text)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',p.organization_name,'kind',p.organization_type,
    'canManage',public.organization_actor_role(o.id,p_actor) in ('owner','manager')) order by p.organization_name,o.id),'[]'::jsonb)
  from public.organizations o join public.partner_annuaire_entries e on e.id=o.partner_entry_id
  join public.partner_onboarding_requests p on p.id=e.source_request_id
  where o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
    and p.organization_type in ('entreprise','commerce','association')
    and public.organization_actor_role(o.id,p_actor) is not null
    and exists(select 1 from public.organization_memberships m where m.organization_id=o.id and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null)
$$;

create or replace function public.read_organization_environmental_reports(p_org uuid,p_actor text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if coalesce(public.organization_actor_role(p_org,p_actor),'') not in ('owner','manager') or not exists(select 1 from public.organization_memberships m where m.organization_id=p_org and m.clerk_user_id=p_actor and m.state='active' and m.site_id is null) then
    raise exception 'organization access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(x order by x->>'createdAt' desc) from (
    select jsonb_build_object('id',r.id,'title',r.title,'version',v.version,'aggregate',case when v.source='authorized_declarations' and (not v.public_eligible or v.aggregate->>'footprintContract' is distinct from 'organization-ai-footprint-v2') then jsonb_build_object('source',v.source,'status','UNAVAILABLE','carbonKg',null) else v.aggregate end,
      'open',r.contributions_open,'published',r.published_version=v.version,'createdAt',v.created_at) x
    from public.organization_environmental_reports r join public.organization_environmental_report_versions v on v.report_id=r.id
    where r.organization_id=p_org order by v.created_at desc limit 100) q),'[]'::jsonb);
end $$;

-- Hide unverified historical personal aggregates from public report readers.
create or replace function public.public_organization_environmental_reports(p_org uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('open',r.contributions_open,'id',r.id,'title',r.title,'version',v.version,'aggregate',case when v.source='authorized_declarations' and (not v.public_eligible or v.aggregate->>'footprintContract' is distinct from 'organization-ai-footprint-v2') then jsonb_build_object('source',v.source,'status','UNAVAILABLE','carbonKg',null) else v.aggregate end)
    order by r.created_at desc),'[]'::jsonb)
  from public.organization_environmental_reports r
  join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=r.published_version
  join public.organizations o on o.id=r.organization_id
  join public.partner_annuaire_entries e on e.id=o.partner_entry_id
  join public.partner_onboarding_requests p on p.id=e.source_request_id
  where r.organization_id=p_org and o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
$$;

create or replace function public.list_public_organization_environmental_reports()
returns jsonb language sql stable security definer set search_path=pg_catalog,public,pg_temp as $$
  select coalesce(jsonb_agg(x),'[]'::jsonb) from (
    select jsonb_build_object('organizationId',o.id,'organizationName',p.organization_name,
      'open',r.contributions_open,'id',r.id,'title',r.title,'version',v.version,'aggregate',case when v.source='authorized_declarations' and (not v.public_eligible or v.aggregate->>'footprintContract' is distinct from 'organization-ai-footprint-v2') then jsonb_build_object('source',v.source,'status','UNAVAILABLE','carbonKg',null) else v.aggregate end) x
    from public.organization_environmental_reports r
    join public.organization_environmental_report_versions v on v.report_id=r.id and v.version=r.published_version
    join public.organizations o on o.id=r.organization_id
    join public.partner_annuaire_entries e on e.id=o.partner_entry_id
    join public.partner_onboarding_requests p on p.id=e.source_request_id
    where o.disabled_at is null and e.publication_status='accepted' and p.status='accepted'
    order by r.created_at desc limit 100
  ) q
$$;
