-- IA-001: compare the exact scientific snapshot under the declaration lock.
-- The expected revision is transient and is never stored in the action link.
-- Acquire the report lock before reading engagement state in a separate statement.
-- Qualify link columns against the table-returning function output names.
create or replace function public.create_action_with_relations(
  p_action jsonb,
  p_organizers jsonb,
  p_registrations jsonb,
  p_creator_id text,
  p_client_request_id text default null,
  p_client_request_fingerprint text default null,
  p_organizer_required boolean default true
)
returns table (action_id uuid, replayed boolean)
language plpgsql security definer
set search_path = public, pg_catalog
as $$
declare
  v_action_id uuid;
  v_replayed boolean;
  v_link jsonb := p_action -> '_enterprise_organization_link';
  v_ai jsonb := p_action -> '_personal_ai_link';
  v_declaration uuid;
  v_revision record;
  v_collective jsonb := p_action -> '_collective_environmental_link';
  v_report uuid;
begin
  if v_collective is not null then
    if v_ai is not null or jsonb_typeof(v_collective) <> 'object'
      or jsonb_typeof(v_collective -> 'report_id') <> 'string'
      or jsonb_typeof(v_collective -> 'publish_aggregate') <> 'boolean'
      or p_client_request_id is null or coalesce(p_action ->> 'action_phase','') <> 'pre_action'
    then raise exception 'invalid collective action link' using errcode='22023'; end if;
    v_report := (v_collective ->> 'report_id')::uuid;
    -- Serialize with engagement changes before reading the engagement state.
    perform 1 from public.organization_environmental_reports where id=v_report for share;
    if not found then raise exception 'collective engagement unavailable' using errcode='42501'; end if;
    perform 1 from public.organization_environmental_reports r
      join public.organizations o on o.id=r.organization_id and o.disabled_at is null
      where r.id=v_report and r.contributions_open
        and (public.is_public_environmental_report(r.id) or exists(select 1 from public.environmental_report_invites i
          where i.report_id=r.id and i.actor=p_creator_id))
        and exists(select 1 from public.environmental_report_engagements g
          where g.report_id=r.id and g.actor=p_creator_id and g.active)
        and (not public.is_public_environmental_report(r.id) or (v_collective ->> 'publish_aggregate')::boolean)
      ;
    if not found then raise exception 'collective engagement unavailable' using errcode='42501'; end if;
  end if;
  perform set_config('cleanmymap.action_creation_provenance', 'real', true);

  select result.action_id, result.replayed
  into v_action_id, v_replayed
  from public.create_action_with_relations_legacy(
    p_action, p_organizers, p_registrations, p_creator_id,
    p_client_request_id, p_client_request_fingerprint, p_organizer_required
  ) result;

  if not coalesce(v_replayed, false) then
    update public.actions
    set action_timezone = coalesce(
      nullif(btrim(p_action ->> 'action_timezone'), ''),
      action_timezone,
      'Europe/Paris'
    )
    where id = v_action_id;
  end if;

  if v_link is not null then
    if jsonb_typeof(v_link) <> 'object'
      or jsonb_typeof(v_link -> 'organization_id') <> 'string'
      or jsonb_typeof(v_link -> 'request_id') <> 'string'
      or (v_link ? 'site_id' and jsonb_typeof(v_link -> 'site_id') not in ('string', 'null'))
    then
      raise exception using errcode = '22023', message = 'invalid organization action link';
    end if;

    perform public.link_organization_action(
      (v_link ->> 'organization_id')::uuid,
      p_creator_id,
      v_action_id,
      nullif(v_link ->> 'site_id', '')::uuid,
      (v_link ->> 'request_id')::uuid
    );
  end if;

  if v_ai is not null then
    if jsonb_typeof(v_ai) <> 'object' or jsonb_typeof(v_ai -> 'projection') <> 'object'
      or coalesce(v_ai -> 'projection' ->> 'version', '') <> 'personal-ai-cleanwalk-link-v1'
      or p_client_request_id is null or coalesce(p_action ->> 'action_phase', '') <> 'pre_action'
    then raise exception 'invalid AI action link' using errcode = '22023'; end if;
    v_declaration := (v_ai ->> 'declaration_id')::uuid;
    -- The row lock serializes attachment with edits and revocation.
    select d.snapshot, d.methodology_version, d.factor_version into v_revision
      from public.personal_ai_declarations d where d.id = v_declaration
      and d.owner_clerk_id = p_creator_id and d.status = 'ACTIVE' for update;
    if not found then raise exception 'AI declaration access denied' using errcode = '42501'; end if;
    if coalesce(v_replayed, false) then
      if not exists (select 1 from public.personal_ai_action_links l where l.action_id = v_action_id
        and l.declaration_id = v_declaration and l.owner_clerk_id = p_creator_id
        and l.projection = v_ai -> 'projection')
      then raise exception 'AI action replay conflict' using errcode = '23505'; end if;
    else
      if jsonb_typeof(v_ai -> 'expected_revision') is distinct from 'object'
        or (v_ai -> 'expected_revision' -> 'snapshot') is distinct from v_revision.snapshot
        or (v_ai -> 'expected_revision' ->> 'method') is distinct from v_revision.methodology_version
        or (v_ai -> 'expected_revision' ->> 'factor') is distinct from v_revision.factor_version
      then raise exception 'AI declaration scientific revision changed' using errcode = 'PT409'; end if;
      update public.personal_ai_declarations set scoped_snapshot = true where id = v_declaration;
      insert into public.personal_ai_action_links(action_id, declaration_id, owner_clerk_id, projection)
        values (v_action_id, v_declaration, p_creator_id, v_ai -> 'projection');
    end if;
  end if;
  if v_collective is not null then
    if coalesce(v_replayed,false) then
      if not exists(select 1 from public.environmental_report_action_links l where l.action_id = v_action_id
        and report_id=v_report and actor=p_creator_id
        and publish_aggregate=(v_collective ->> 'publish_aggregate')::boolean)
      then raise exception 'collective action replay conflict' using errcode='23505'; end if;
    else
      if exists(select 1 from public.personal_ai_action_links l where l.action_id = v_action_id)
      then raise exception 'action already linked' using errcode='23505'; end if;
      insert into public.environmental_report_action_links(action_id,report_id,actor,publish_aggregate)
        values(v_action_id,v_report,p_creator_id,(v_collective ->> 'publish_aggregate')::boolean);
    end if;
  end if;
  return query select v_action_id, v_replayed;
end;
$$;
revoke all on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) to service_role;

create function public.personal_ai_action_revision_lock_enabled()
returns boolean language sql stable set search_path = pg_catalog as $$ select true $$;
revoke all on function public.personal_ai_action_revision_lock_enabled() from public, anon, authenticated;
grant execute on function public.personal_ai_action_revision_lock_enabled() to service_role;
