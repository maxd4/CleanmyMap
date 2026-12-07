begin;

-- PURPOSE: keep manually declared, unidentified products distinct from the explicit generic OTHER provider.
-- DATA: no historical declaration, hash, snapshot, counter or status is rewritten.
-- SECURITY: preserve the resolver's private ACL and the existing overlap helper boundary.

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
    when upper(coalesce(p_provider, '')) = 'MANUAL' then 'unidentified:manual'
    else 'other:provider'
  end;
$$;

-- CREATE OR REPLACE preserves the resolver's existing private privileges.
commit;
