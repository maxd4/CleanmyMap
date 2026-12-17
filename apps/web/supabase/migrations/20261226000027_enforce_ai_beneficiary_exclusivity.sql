create or replace function private.personal_ai_declaration_exclusively_owned_by(
  d public.personal_ai_declarations,
  k text,
  owner_id text,
  actor text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select d.id is not null
    and d.status = 'ACTIVE'
    and (
      (
        k = 'personal'
        and d.owner_clerk_id = actor
        and d.personal_visibility is true
        and not exists (
          select 1
          from public.personal_ai_organization_links l
          where l.declaration_id = d.id
        )
      )
      or (
        k = 'organization'
        and d.personal_visibility is false
        and (
          select count(*)
          from public.personal_ai_organization_links l
          where l.declaration_id = d.id
        ) = 1
        and exists (
          select 1
          from public.personal_ai_organization_links l
          where l.declaration_id = d.id
            and l.organization_id::text = owner_id
        )
      )
    );
$$;

create or replace function private.environmental_goal_source(
  k text,
  owner_id text,
  actor text,
  kind text,
  source_id uuid,
  p_version integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  result jsonb;
begin
  perform private.environmental_goal_authorize(k, owner_id, actor);
  if kind = 'declaration' then
    select jsonb_build_object(
      'snapshot', d.snapshot,
      'method', d.methodology_version,
      'factor', d.factor_version,
      'start', d.period_start_utc,
      'end', d.period_end_utc,
      'declaration', d.declaration
    )
    into result
    from public.personal_ai_declarations d
    where d.id = source_id
      and private.personal_ai_declaration_exclusively_owned_by(d, k, owner_id, actor);
  elsif kind = 'report' and k = 'organization' then
    select jsonb_build_object(
      'aggregate', v.aggregate,
      'version', v.version,
      'source', v.source
    )
    into result
    from public.organization_environmental_reports r
    join public.organization_environmental_report_versions v on v.report_id = r.id
    where r.id = source_id
      and r.organization_id::text = owner_id
      and v.version = p_version;
  end if;
  if result is null then
    raise exception 'source_forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object('data', result, 'fingerprint', md5(result::text));
end;
$$;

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
  perform private.environmental_goal_authorize(k, owner_id, actor);
  if request_id is null
    or nullif(btrim(reason), '') is null
    or jsonb_typeof(targets) is distinct from 'object'
    or jsonb_typeof(methodology) is distinct from 'object'
    or jsonb_typeof(source_ref) is distinct from 'object'
    or length(btrim(title)) not between 1 and 120 then
    raise exception 'invalid_goal' using errcode = '22023';
  end if;
  if jsonb_typeof(targets->'wasteKg') is distinct from 'number'
    or jsonb_typeof(targets->'butts') is distinct from 'number'
    or (targets->>'wasteKg')::numeric < 0
    or (targets->>'butts')::numeric < 0
    or (targets->>'wasteKg')::numeric <> trunc((targets->>'wasteKg')::numeric)
    or (targets->>'butts')::numeric <> trunc((targets->>'butts')::numeric) then
    raise exception 'invalid_targets' using errcode = '22023';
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
    private.environmental_goal_source(
      k,
      owner_id,
      actor,
      source_ref->>'kind',
      (source_ref->>'id')::uuid,
      (source_ref->>'version')::integer
    )->>'fingerprint'
  ) then
    raise exception 'source_changed' using errcode = 'PT409';
  end if;

  if exists (
    select 1
    from public.environmental_goals z
    join public.environmental_goal_versions ver
      on ver.goal_id = z.id
     and ver.version = z.current_version
    where z.owner_kind = k
      and z.owner_key = owner_id
      and z.id is distinct from goal
      and ver.source_ref->>'kind' = source_ref->>'kind'
      and ver.source_ref->>'id' = source_ref->>'id'
  ) then
    raise exception 'plan_already_adopted' using errcode = '23505';
  end if;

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
        public_version = null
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
      private.environmental_goal_source(
        k,
        owner_id,
        actor,
        source_ref->>'kind',
        (source_ref->>'id')::uuid,
        (source_ref->>'version')::integer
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

create or replace function public.resolve_legacy_personal_ai_owner(
  p_actor text,
  p_declaration uuid,
  p_org uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  d public.personal_ai_declarations;
  v_link_count integer;
begin
  if nullif(btrim(p_reason), '') is null then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  select *
  into d
  from public.personal_ai_declarations
  where id = p_declaration
    and owner_clerk_id = p_actor
  for update;
  if not found then
    raise exception 'declaration_forbidden' using errcode = '42501';
  end if;
  if d.status is distinct from 'ACTIVE' then
    raise exception 'declaration_inactive' using errcode = 'PT409';
  end if;

  perform 1
  from public.personal_ai_organization_links
  where declaration_id = d.id
  for update;
  select count(*)
  into v_link_count
  from public.personal_ai_organization_links
  where declaration_id = d.id;

  if not ((d.personal_visibility is true and v_link_count >= 1) or v_link_count > 1) then
    raise exception 'already_resolved' using errcode = 'PT409';
  end if;

  if p_org is not null then
    if not exists (
      select 1
      from public.personal_ai_organization_links
      where declaration_id = d.id
        and organization_id = p_org
    ) then
      raise exception 'owner_forbidden' using errcode = '42501';
    end if;
    perform public.organization_lock_enabled(p_org);
    perform 1
    from public.organization_memberships
    where organization_id = p_org
      and clerk_user_id = p_actor
      and state = 'active'
    for share;
    if not found
      or public.organization_actor_role(p_org, p_actor) is null
      or not exists (
        select 1
        from public.organizations o
        join public.partner_annuaire_entries e on e.id = o.partner_entry_id
        join public.partner_onboarding_requests p on p.id = e.source_request_id
        where o.id = p_org
          and o.disabled_at is null
          and e.publication_status = 'accepted'
          and p.status = 'accepted'
          and p.organization_type in ('entreprise', 'commerce', 'association')
      ) then
      raise exception 'organization_forbidden' using errcode = '42501';
    end if;
  end if;

  insert into public.personal_ai_owner_resolution_audit(declaration_id, actor, previous_links, chosen_org, reason)
  select d.id, p_actor, coalesce(jsonb_agg(organization_id order by organization_id), '[]'::jsonb), p_org, p_reason
  from public.personal_ai_organization_links
  where declaration_id = d.id;

  delete from public.personal_ai_organization_links
  where declaration_id = d.id
    and organization_id is distinct from p_org;
  update public.personal_ai_declarations
  set personal_visibility = (p_org is null)
  where id = d.id;
end;
$$;

revoke all on function private.personal_ai_declaration_exclusively_owned_by(public.personal_ai_declarations, text, text, text) from public, anon, authenticated;
grant execute on function private.personal_ai_declaration_exclusively_owned_by(public.personal_ai_declarations, text, text, text) to service_role;

revoke all on function private.environmental_goal_source(text, text, text, text, uuid, integer) from public, anon, authenticated;
grant execute on function private.environmental_goal_source(text, text, text, text, uuid, integer) to service_role;

revoke all on function public.adopt_environmental_goal(text, text, text, uuid, uuid, integer, text, jsonb, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.adopt_environmental_goal(text, text, text, uuid, uuid, integer, text, jsonb, jsonb, jsonb, text) to service_role;

revoke all on function public.resolve_legacy_personal_ai_owner(text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.resolve_legacy_personal_ai_owner(text, uuid, uuid, text) to service_role;
