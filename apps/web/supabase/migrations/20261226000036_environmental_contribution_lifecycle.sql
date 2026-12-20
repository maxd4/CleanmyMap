-- ENG-16: one canonical contribution lifecycle. Goal links are exclusive;
-- revisions retain the original tariff and evidence privately.
create table public.environmental_contributions (
  id uuid primary key default gen_random_uuid(),
  owner_kind text not null check(owner_kind in ('personal','organization')),
  owner_key text not null,
  created_by text not null,
  source_key text unique,
  version integer not null check(version>0),
  snapshot jsonb not null,
  goal_id uuid references public.environmental_goals(id) on delete restrict,
  goal_version integer,
  check ((goal_id is null)=(goal_version is null)),
  foreign key(goal_id,goal_version) references public.environmental_goal_versions(goal_id,version)
);
create index on public.environmental_contributions(owner_kind,owner_key);
create table public.environmental_contribution_versions (
  contribution_id uuid not null references public.environmental_contributions(id) on delete restrict,
  version integer not null,
  actor text not null,
  request_id uuid not null,
  command jsonb not null,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key(contribution_id,version),
  unique(actor,request_id)
);
alter table public.environmental_contributions enable row level security;
alter table public.environmental_contribution_versions enable row level security;
revoke all on public.environmental_contributions,public.environmental_contribution_versions from public,anon,authenticated,service_role;

create function public.write_environmental_contribution(
  k text, owner_id text, actor text, request_id uuid, command jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare c public.environmental_contributions; previous public.environmental_contribution_versions;
  g public.environmental_goals; op text:=command->>'operation'; result uuid;
  dest_kind text; dest_key text; next_version integer; next_snapshot jsonb; next_goal uuid; next_goal_version integer;
  incoming jsonb:=jsonb_build_object('scope',k,'owner',owner_id,'command',command);
begin
  if k is null or owner_id is null or actor is null then raise exception 'access denied' using errcode='42501'; end if;
  perform private.environmental_goal_authorize(k,owner_id,actor);
  if request_id is null or op not in ('create','revise','cancel','assign','unassign','transfer') or op is null then
    raise exception 'invalid contribution command' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor||':'||request_id::text,0));
  select * into previous from public.environmental_contribution_versions v where v.actor=write_environmental_contribution.actor
    and v.request_id=write_environmental_contribution.request_id;
  if found then
    -- Server-derived catalog and tariff versions may change between retries.
    -- Compare the submitted intent and retain the original stored projection.
    if (previous.command #- '{command,snapshot,tariff}' #- '{command,snapshot,catalogVersion}')
      is distinct from (incoming #- '{command,snapshot,tariff}' #- '{command,snapshot,catalogVersion}') then
      raise exception 'request_reused' using errcode='PT409'; end if;
    return previous.contribution_id;
  end if;
  -- Serialize capacity checks for both owners, in a consistent order.
  dest_kind:=case when op='transfer' then command->>'destinationKind' else k end;
  dest_key:=case when op='transfer' then command->>'destinationKey' else owner_id end;
  if dest_kind is null or dest_key is null then raise exception 'invalid destination' using errcode='22023'; end if;
  if op='transfer' then perform private.environmental_goal_authorize(dest_kind,dest_key,actor); end if;
  perform pg_advisory_xact_lock(x) from (
    select distinct hashtextextended('environmental-contribution:'||v,0) x
    from unnest(array[k||':'||owner_id,dest_kind||':'||dest_key]) v order by x
  ) locks;
  if (op='create' or (op='transfer' and (dest_kind,dest_key) is distinct from (k,owner_id)))
    and (select count(*) from public.environmental_contributions where owner_kind=dest_kind and owner_key=dest_key)>=1000 then
    raise exception 'contribution_limit' using errcode='22023'; end if;
  if op='create' then
    next_snapshot:=command->'snapshot';
    if jsonb_typeof(next_snapshot) is distinct from 'object' or next_snapshot->>'status' not in ('planned','declared','documented')
      or next_snapshot->>'status' is null then raise exception 'invalid snapshot' using errcode='22023'; end if;
    result:=gen_random_uuid(); next_version:=1;
    insert into public.environmental_contributions(id,owner_kind,owner_key,created_by,source_key,version,snapshot)
      values(result,k,owner_id,actor,nullif(command->>'sourceKey',''),next_version,next_snapshot);
  else
    select * into c from public.environmental_contributions where id=(command->>'id')::uuid for update;
    if not found or c.owner_kind<>k or c.owner_key<>owner_id then raise exception 'contribution_forbidden' using errcode='42501'; end if;
    if c.version is distinct from (command->>'expected')::integer then raise exception 'revision_conflict' using errcode='PT409'; end if;
    result:=c.id; next_version:=c.version+1; next_snapshot:=c.snapshot;
    next_goal:=c.goal_id; next_goal_version:=c.goal_version; dest_kind:=k; dest_key:=owner_id;
    if op='revise' then
      next_snapshot:=command->'snapshot';
      if jsonb_typeof(next_snapshot) is distinct from 'object' or next_snapshot->>'status' not in ('planned','declared','documented')
        or next_snapshot->>'status' is null or c.snapshot->>'status'='cancelled' then
        raise exception 'invalid revision' using errcode='PT409'; end if;
      -- A revised claim must be explicitly reassigned after review.
      if next_snapshot->>'kind'='funding' and c.snapshot->>'kind'='funding'
        and next_snapshot->>'project' is not distinct from c.snapshot->>'project'
        and next_snapshot->>'offerId' is not distinct from c.snapshot->>'offerId'
        and next_snapshot->>'currency' is not distinct from c.snapshot->>'currency' then
        next_snapshot:=jsonb_set(next_snapshot,'{tariff}',coalesce(c.snapshot->'tariff','null'::jsonb));
      end if;
      next_goal:=null; next_goal_version:=null;
    elsif op='cancel' then
      next_snapshot:=jsonb_set(c.snapshot,'{status}','"cancelled"'); next_goal:=null; next_goal_version:=null;
    elsif op='assign' then
      if c.snapshot->>'status' not in ('declared','documented') or c.goal_id is not null then
        raise exception 'allocation_conflict' using errcode='PT409'; end if;
      select * into g from public.environmental_goals where id=(command->>'goalId')::uuid for share;
      if not found or g.owner_kind<>k or g.owner_key<>owner_id then raise exception 'goal_forbidden' using errcode='42501'; end if;
      if not g.effective then raise exception 'goal_ineligible' using errcode='PT409'; end if;
      if g.current_version is distinct from (command->>'goalVersion')::integer then raise exception 'revision_conflict' using errcode='PT409'; end if;
      if not exists(select 1 from public.environmental_goal_versions v where v.goal_id=g.id and v.version=g.current_version
        and v.targets->>'contract'='ai-environmental-goal-v2' and v.targets->>'scope'=c.snapshot->>'scope') then
        raise exception 'goal_scope_conflict' using errcode='PT409'; end if;
      next_goal:=g.id; next_goal_version:=g.current_version;
    elsif op='unassign' then
      next_goal:=null; next_goal_version:=null;
    elsif op='transfer' then
      dest_kind:=command->>'destinationKind'; dest_key:=command->>'destinationKey';
      perform private.environmental_goal_authorize(dest_kind,dest_key,actor);
      if dest_kind=k and dest_key=owner_id then raise exception 'same destination' using errcode='22023'; end if;
      next_goal:=null; next_goal_version:=null;
    end if;
    update public.environmental_contributions set owner_kind=dest_kind,owner_key=dest_key,
      version=next_version,snapshot=next_snapshot,goal_id=next_goal,goal_version=next_goal_version where id=result;
  end if;
  insert into public.environmental_contribution_versions(contribution_id,version,actor,request_id,command,snapshot)
    values(result,next_version,actor,request_id,incoming,
      jsonb_build_object('value',next_snapshot,'goalId',next_goal,'goalVersion',next_goal_version,
        'ownerKind',coalesce(dest_kind,k),'ownerKey',coalesce(dest_key,owner_id)));
  return result;
exception when unique_violation then
  raise exception 'contribution_conflict' using errcode='PT409';
end $$;

create function public.read_environmental_contributions(k text,owner_id text,actor text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
begin
  if k is null or owner_id is null or actor is null then raise exception 'access denied' using errcode='42501'; end if;
  perform private.environmental_goal_authorize(k,owner_id,actor);
  return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'version',c.version,
    'goalId',c.goal_id,'goalVersion',c.goal_version,'snapshot',
    (case when c.created_by=actor then c.snapshot else c.snapshot-'evidence' end)
      ||jsonb_build_object('evidenceRecorded',c.snapshot ? 'evidence')) order by c.id)
    from public.environmental_contributions c where c.owner_kind=k and c.owner_key=owner_id),'[]'::jsonb);
end $$;
create function public.read_environmental_contribution_history(k text,owner_id text,actor text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,private,pg_temp as $$
declare c public.environmental_contributions;
begin
  if k is null or owner_id is null or actor is null then raise exception 'access denied' using errcode='42501'; end if;
  perform private.environmental_goal_authorize(k,owner_id,actor);
  select * into c from public.environmental_contributions where id=p_id and owner_kind=k and owner_key=owner_id;
  if not found then raise exception 'contribution_forbidden' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('version',v.version,'at',v.created_at,
    'value',case when c.created_by=actor then v.snapshot->'value' else (v.snapshot->'value')-'evidence' end,
    'goalId',v.snapshot->'goalId','goalVersion',v.snapshot->'goalVersion') order by v.version)
    from public.environmental_contribution_versions v where v.contribution_id=p_id
      and v.snapshot->>'ownerKind'=k and v.snapshot->>'ownerKey'=owner_id),'[]'::jsonb);
end $$;
revoke all on function public.write_environmental_contribution(text,text,text,uuid,jsonb),
  public.read_environmental_contributions(text,text,text),
  public.read_environmental_contribution_history(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.write_environmental_contribution(text,text,text,uuid,jsonb),
  public.read_environmental_contributions(text,text,text),
  public.read_environmental_contribution_history(text,text,text,uuid) to service_role;
