-- PURPOSE: persist reusable, sanitized organization action form templates.
-- CALLER: protected organization action-template API using the server client.
-- AUTHORIZATION_BOUNDARY: server checks active owner/manager membership; RLS
-- limits authenticated direct reads to the matching Clerk JWT subject.
-- IDEMPOTENCY: template IDs are generated once; archive is a timestamp update.
-- ATOMICITY: each API operation is one row mutation; no child action is changed.
-- FAILURE_BEHAVIOR: invalid or out-of-scope writes fail closed at API/RLS.
-- SEARCH_PATH: the policy helper pins public, pg_temp.
-- GRANTS: authenticated gets scoped SELECT only; anon gets no privileges;
-- service_role gets server-only SELECT/INSERT/UPDATE and no DELETE.

create table public.action_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  configuration jsonb not null default '{}'::jsonb
    check (jsonb_typeof(configuration) = 'object')
    check (not configuration ?| array[
      'actionId', 'actionDate', 'notes', 'volunteerParticipation',
      'participants', 'participantIds', 'registrations', 'attendance',
      'measurements', 'answers', 'token', 'role', 'activeRole',
      'routeCalibrationContext'
    ]),
  created_by_clerk_id text not null check (length(btrim(created_by_clerk_id)) between 1 and 255),
  updated_by_clerk_id text not null check (length(btrim(updated_by_clerk_id)) between 1 and 255),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  unique (organization_id, id)
);

create index action_templates_org_active_updated_idx
  on public.action_templates (organization_id, updated_at desc, id)
  where archived_at is null;

alter table public.actions
  add column template_id uuid references public.action_templates(id) on delete set null;

create index actions_template_id_idx on public.actions (template_id) where template_id is not null;

alter table public.action_templates enable row level security;

create function public.current_actor_can_manage_action_templates(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    public.organization_actor_role(p_org, (select auth.jwt()) ->> 'sub') in ('owner', 'manager'),
    false
  )
$$;

revoke all on function public.current_actor_can_manage_action_templates(uuid)
  from public, anon, service_role;
grant execute on function public.current_actor_can_manage_action_templates(uuid)
  to authenticated;

create policy action_templates_select_manager
  on public.action_templates
  for select
  to authenticated
  using (public.current_actor_can_manage_action_templates(organization_id));

revoke all on table public.action_templates from public, anon, authenticated, service_role;
grant select on table public.action_templates to authenticated;
grant select, insert, update on table public.action_templates to service_role;
comment on table public.action_templates is
  'Reusable organization form configuration only; never executed action evidence or participant state.';
comment on column public.actions.template_id is
  'Optional source template reference; deleting a template clears only this reference and never changes action history.';
