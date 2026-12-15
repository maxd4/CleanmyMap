-- Private, canonical AI declarations. Only verified server identities call these RPCs.
-- Links never duplicate snapshots. Membership is checked again on every read.
alter table public.personal_ai_declarations
  add column personal_visibility boolean not null default true,
  add column scoped_snapshot boolean not null default false;

create table public.personal_ai_link_requests (
  owner_clerk_id text not null,
  request_id uuid not null,
  declaration_id uuid not null unique references public.personal_ai_declarations(id) on delete cascade,
  request_payload jsonb not null,
  personal_scope boolean not null,
  primary key (owner_clerk_id, request_id)
);
create table public.personal_ai_organization_links (
  declaration_id uuid not null references public.personal_ai_declarations(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete restrict,
  linked_by_clerk_id text not null,
  primary key (declaration_id, organization_id)
);
create table public.personal_ai_action_links (
  action_id uuid primary key references public.actions(id) on delete cascade,
  declaration_id uuid not null references public.personal_ai_declarations(id) on delete cascade,
  owner_clerk_id text not null,
  projection jsonb not null check (jsonb_typeof(projection) = 'object')
);
alter table public.personal_ai_link_requests enable row level security;
alter table public.personal_ai_organization_links enable row level security;
alter table public.personal_ai_action_links enable row level security;
revoke all on public.personal_ai_link_requests, public.personal_ai_organization_links,
  public.personal_ai_action_links from public, anon, authenticated, service_role;

create function public.save_personal_ai_scoped(p_actor text, p_request_id uuid, p_request jsonb,
  p_declaration jsonb, p_quick jsonb, p_snapshot jsonb, p_method text, p_factor text,
  p_personal boolean, p_organizations uuid[])
returns uuid language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare v_id uuid; v_previous jsonb; v_org uuid;
begin
  if p_actor is null or length(p_actor) not between 1 and 255 or p_request_id is null
    or p_personal is null or p_organizations is null
    or cardinality(p_organizations) > 20
    or (not p_personal and cardinality(p_organizations) = 0)
    or cardinality(p_organizations) <> (select count(distinct x) from unnest(p_organizations) x)
  then raise exception 'invalid scope' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor, 0));
  -- Lock organization rows in a stable order before checking current permissions.
  for v_org in select x from unnest(p_organizations) x order by x loop
    perform public.organization_lock_enabled(v_org);
    perform 1 from public.organization_memberships where organization_id = v_org
      and clerk_user_id = p_actor and state = 'active' for share;
    if public.organization_actor_role(v_org, p_actor) is null
      or public.organization_actor_role(v_org, p_actor) not in ('owner', 'manager')
    then raise exception 'organization access denied' using errcode = '42501'; end if;
  end loop;
  select declaration_id, request_payload into v_id, v_previous from public.personal_ai_link_requests
    where owner_clerk_id = p_actor and request_id = p_request_id;
  if found then
    if v_previous is distinct from p_request then raise exception 'request identity conflict' using errcode = '23505'; end if;
    return v_id;
  end if;
  select id into v_id from public.save_personal_ai_declaration_for_owner(
    p_actor, null, p_declaration, p_quick, p_snapshot, p_method, p_factor, null) limit 1;
  if v_id is null then raise exception 'declaration not saved'; end if;
  update public.personal_ai_declarations set personal_visibility = p_personal, scoped_snapshot = true where id = v_id;
  insert into public.personal_ai_link_requests values (p_actor, p_request_id, v_id, p_request, p_personal);
  insert into public.personal_ai_organization_links
    select v_id, x, p_actor from unnest(p_organizations) x;
  return v_id;
end; $$;

create function public.read_personal_ai_scoped(p_actor text, p_org uuid)
returns table (declaration_id uuid, snapshot jsonb)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if public.organization_actor_role(p_org, p_actor) is null
    or public.organization_actor_role(p_org, p_actor) not in ('owner','manager')
  then raise exception 'organization access denied' using errcode = '42501'; end if;
  return query select d.id, d.snapshot from public.personal_ai_organization_links l
    join public.personal_ai_declarations d on d.id = l.declaration_id
    where l.organization_id = p_org and d.status = 'ACTIVE';
end; $$;

-- Owners can revoke their own shares even after losing organization membership.
create function public.list_personal_ai_shares(p_actor text)
returns table (declaration_id uuid, organization_id uuid)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select l.declaration_id, l.organization_id from public.personal_ai_organization_links l
    join public.personal_ai_declarations d on d.id = l.declaration_id
    where d.owner_clerk_id = p_actor order by d.created_at desc, l.organization_id
$$;
create function public.revoke_personal_ai_share(p_actor text, p_declaration uuid, p_org uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_actor, 0));
  perform 1 from public.personal_ai_declarations where id = p_declaration and owner_clerk_id = p_actor for update;
  if not found then raise exception 'declaration access denied' using errcode = '42501'; end if;
  delete from public.personal_ai_organization_links where declaration_id = p_declaration and organization_id = p_org;
  if not found then return false; end if;
  if not exists (select 1 from public.personal_ai_organization_links where declaration_id = p_declaration) then
    update public.personal_ai_declarations set personal_visibility = true where id = p_declaration;
  end if;
  return true;
end; $$;
revoke all on function public.list_personal_ai_shares(text) from public, anon, authenticated;
revoke all on function public.revoke_personal_ai_share(text,uuid,uuid) from public, anon, authenticated;
grant execute on function public.list_personal_ai_shares(text) to service_role;
grant execute on function public.revoke_personal_ai_share(text,uuid,uuid) to service_role;

revoke all on function public.save_personal_ai_scoped(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[]) from public, anon, authenticated;
revoke all on function public.read_personal_ai_scoped(text,uuid) from public, anon, authenticated;
grant execute on function public.save_personal_ai_scoped(text,uuid,jsonb,jsonb,jsonb,jsonb,text,text,boolean,uuid[]) to service_role;
grant execute on function public.read_personal_ai_scoped(text,uuid) to service_role;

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
begin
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
    perform 1 from public.personal_ai_declarations where id = v_declaration
      and owner_clerk_id = p_creator_id and status = 'ACTIVE' for share;
    if not found then raise exception 'AI declaration access denied' using errcode = '42501'; end if;
    if coalesce(v_replayed, false) then
      if not exists (select 1 from public.personal_ai_action_links where action_id = v_action_id
        and declaration_id = v_declaration and owner_clerk_id = p_creator_id
        and projection = v_ai -> 'projection')
      then raise exception 'AI action replay conflict' using errcode = '23505'; end if;
    else
      update public.personal_ai_declarations set scoped_snapshot = true where id = v_declaration;
      insert into public.personal_ai_action_links(action_id, declaration_id, owner_clerk_id, projection)
        values (v_action_id, v_declaration, p_creator_id, v_ai -> 'projection');
    end if;
  end if;
  return query select v_action_id, v_replayed;
end;
$$;

-- Linked scientific snapshots cannot be edited out from under an existing shared link.
create function public.guard_personal_ai_linked_snapshot()
returns trigger language plpgsql set search_path = pg_catalog, public, pg_temp as $$
begin
  if (new.owner_clerk_id, new.quick_scenario, new.declaration, new.snapshot, new.methodology_version, new.factor_version,
      new.period_start_utc, new.period_end_utc) is distinct from
     (old.owner_clerk_id, old.quick_scenario, old.declaration, old.snapshot, old.methodology_version, old.factor_version,
      old.period_start_utc, old.period_end_utc)
    and (old.scoped_snapshot or exists (select 1 from public.personal_ai_organization_links where declaration_id = old.id)
      or exists (select 1 from public.personal_ai_action_links where declaration_id = old.id))
  then raise exception 'linked scientific snapshot is immutable' using errcode = '23514'; end if;
  return new;
end; $$;
create trigger personal_ai_linked_snapshot_immutable before update on public.personal_ai_declarations
  for each row execute function public.guard_personal_ai_linked_snapshot();
revoke all on function public.guard_personal_ai_linked_snapshot() from public, anon, authenticated;
revoke all on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.create_action_with_relations(jsonb,jsonb,jsonb,text,text,text,boolean) to service_role;
