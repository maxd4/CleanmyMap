begin;

-- PURPOSE: make persisted declaration overlap use the same normalized product identity as import preview.
-- DATA: no declaration, hash, snapshot, counter or status is rewritten.
-- SECURITY: retain the existing private overlap helper ACL and all RLS/transaction boundaries.

create or replace function public.personal_ai_product_identity(p_provider text, p_source_version text)
returns text
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case
    when lower(coalesce(p_source_version, '')) like '%codex%' then 'openai:assistant-allocation'
    when upper(coalesce(p_provider, '')) = 'OPENAI' then 'openai:api'
    when upper(coalesce(p_provider, '')) = 'ANTHROPIC' then 'anthropic:api'
    when upper(coalesce(p_provider, '')) = 'GOOGLE' then 'google:api'
    when upper(coalesce(p_provider, '')) = 'MISTRAL' then 'mistral:api'
    else 'other:provider'
  end;
$$;

revoke all on function public.personal_ai_product_identity(text, text) from public, anon, authenticated, service_role;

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
  select public.personal_ai_product_identity(p_left_provider, p_left_declaration ->> 'sourceVersion')
           = public.personal_ai_product_identity(p_right_provider, p_right_declaration ->> 'sourceVersion')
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

-- CREATE OR REPLACE preserves the helper's existing privileges and callers.
commit;
