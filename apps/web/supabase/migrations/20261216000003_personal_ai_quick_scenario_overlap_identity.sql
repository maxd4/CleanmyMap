begin;

-- PURPOSE: resolve product identity from explicit imports or the separately stored chatbot scenario.
-- CALLER: private overlap predicate and the existing owner-locked table trigger.
-- AUTHORIZATION_BOUNDARY: preserve private function ACLs, RLS, and owner-scoped mutation RPCs.
-- IDEMPOTENCY: no declaration, hash, snapshot, counter, or status is rewritten.
-- ATOMICITY: identity checks remain inside the existing declaration/import transaction.
-- FAILURE_BEHAVIOR: overlapping active sources continue to raise 23P01.
-- SEARCH_PATH: pg_catalog, public; GRANTS: resolver and predicate remain non-callable by API roles.

create or replace function public.personal_ai_product_identity(p_provider text, p_declaration jsonb)
returns text
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case
    when p_declaration #>> '{quickScenario,chatbot}' = 'CHATGPT' then 'openai:assistant-allocation'
    when lower(coalesce(p_declaration ->> 'sourceVersion', '')) like '%codex%' then 'openai:assistant-allocation'
    when upper(coalesce(p_provider, '')) = 'OPENAI'
      and nullif(btrim(p_declaration ->> 'sourceVersion'), '') is not null then 'openai:api'
    when upper(coalesce(p_provider, '')) = 'ANTHROPIC'
      and nullif(btrim(p_declaration ->> 'sourceVersion'), '') is not null then 'anthropic:api'
    when upper(coalesce(p_provider, '')) = 'GOOGLE'
      and nullif(btrim(p_declaration ->> 'sourceVersion'), '') is not null then 'google:api'
    when upper(coalesce(p_provider, '')) = 'MISTRAL'
      and nullif(btrim(p_declaration ->> 'sourceVersion'), '') is not null then 'mistral:api'
    when upper(coalesce(p_provider, '')) = 'MANUAL' then 'unidentified:manual'
    when upper(coalesce(p_provider, '')) = 'OTHER' then 'other:provider'
    else null
  end;
$$;

revoke all on function public.personal_ai_product_identity(text, jsonb) from public, anon, authenticated, service_role;

create or replace function public.personal_ai_declarations_may_overlap(
  p_left_provider text,
  p_left_period_start timestamptz,
  p_left_period_end timestamptz,
  p_left_declaration jsonb,
  p_left_scope jsonb,
  p_right_provider text,
  p_right_period_start timestamptz,
  p_right_period_end timestamptz,
  p_right_declaration jsonb,
  p_right_scope jsonb
)
returns boolean
language sql
immutable
set search_path = pg_catalog, public
as $$
  select public.personal_ai_product_identity(p_left_provider, p_left_declaration)
           is not distinct from public.personal_ai_product_identity(p_right_provider, p_right_declaration)
    and (
      p_left_period_start is null or p_left_period_end is null
      or p_right_period_start is null or p_right_period_end is null
      or tstzrange(p_left_period_start, p_left_period_end, '[)')
           && tstzrange(p_right_period_start, p_right_period_end, '[)')
    )
    and (
      p_left_scope is null or p_right_scope is null
      or jsonb_typeof(p_left_scope) <> 'object' or jsonb_typeof(p_right_scope) <> 'object'
      or not exists (
        select 1
          from jsonb_each_text(p_left_scope) left_scope
          join jsonb_each_text(p_right_scope) right_scope using (key)
         where left_scope.value <> right_scope.value
      )
    );
$$;

revoke all on function public.personal_ai_declarations_may_overlap(text, timestamptz, timestamptz, jsonb, jsonb, text, timestamptz, timestamptz, jsonb, jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.update_personal_ai_chat_scenario_overlap_policy()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status <> 'ACTIVE' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.owner_clerk_id, 0));

  if exists (
    select 1
      from public.personal_ai_declarations existing
     where existing.owner_clerk_id = new.owner_clerk_id
       and existing.id is distinct from new.id
       and existing.status = 'ACTIVE'
       and (
         existing.source_identity_hash is distinct from new.source_identity_hash
         or existing.quick_scenario is not null
         or new.quick_scenario is not null
       )
       and public.personal_ai_declarations_may_overlap(
         coalesce(existing.import_metadata ->> 'provider', existing.declaration ->> 'provider'),
         existing.period_start_utc, existing.period_end_utc,
         existing.declaration || case when existing.quick_scenario is null then '{}'::jsonb
           else jsonb_build_object('quickScenario', existing.quick_scenario) end,
         existing.source_scope,
         coalesce(new.import_metadata ->> 'provider', new.declaration ->> 'provider'),
         new.period_start_utc, new.period_end_utc,
         new.declaration || case when new.quick_scenario is null then '{}'::jsonb
           else jsonb_build_object('quickScenario', new.quick_scenario) end,
         new.source_scope
       )
  ) then
    raise exception 'active personal AI activity period and scope may overlap another source; exclude or reconcile one source'
      using errcode = '23P01';
  end if;
  return new;
end;
$$;

revoke all on function public.update_personal_ai_chat_scenario_overlap_policy() from public, anon, authenticated, service_role;

commit;
