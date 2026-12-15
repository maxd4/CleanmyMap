begin;

-- PURPOSE: persist optional application, work-profile, and reasoning metadata in private AI declarations.
-- CALLER: existing owner-scoped declaration RPC.
-- AUTHORIZATION_BOUNDARY: keep existing RLS, RPC ownership checks, and grants unchanged.
-- IDEMPOTENCY: no new write path or identity; updates retain the existing declaration row.
-- ATOMICITY: constraint replacement is transactional.
-- FAILURE_BEHAVIOR: reject malformed metadata with SQLSTATE 23514.
-- SEARCH_PATH: no new functions.
-- GRANTS: unchanged.

alter table public.personal_ai_declarations
  drop constraint personal_ai_declaration_shape;

alter table public.personal_ai_declarations
  add constraint personal_ai_declaration_shape check (
    jsonb_typeof(declaration) = 'object'
    and declaration - array[
      'normalizationVersion', 'provider', 'source', 'sourceVersion', 'provenance',
      'granularity', 'periodStartUtc', 'periodEndUtc', 'modelRaw', 'modelCanonical',
      'operator', 'execution', 'inferenceRegion', 'access', 'requestCount', 'tokens',
      'modality', 'energy', 'scenarioSelection', 'applicationName',
      'professionalProfile', 'modelReasoningLevel', 'tokenPercentages', 'derivedTokenFields', 'hypotheticalTokenFields', 'apiPricing', 'physicalRefinement'
    ]::text[] = '{}'::jsonb
    and declaration ?& array[
      'normalizationVersion', 'provider', 'source', 'sourceVersion', 'provenance',
      'granularity', 'periodStartUtc', 'periodEndUtc', 'modelRaw', 'modelCanonical',
      'operator', 'execution', 'inferenceRegion', 'access', 'requestCount', 'tokens',
      'modality', 'energy'
    ]::text[]
    and jsonb_typeof(declaration -> 'tokens') = 'object'
    and (declaration -> 'tokens') - array[
      'inputTotal', 'inputUncached', 'cacheRead', 'cacheWrite', 'outputVisible',
      'outputReasoning', 'outputTotal', 'reasoningRelation', 'logicalTotal'
    ]::text[] = '{}'::jsonb
    and (declaration -> 'tokens') ?& array[
      'inputTotal', 'inputUncached', 'cacheRead', 'cacheWrite', 'outputVisible',
      'outputReasoning', 'outputTotal', 'reasoningRelation', 'logicalTotal'
    ]::text[]
    and jsonb_typeof(declaration -> 'modality') = 'object'
    and (declaration -> 'modality') - array['images', 'audioMinutes', 'videoSeconds']::text[] = '{}'::jsonb
    and (declaration -> 'modality') ?& array['images', 'audioMinutes', 'videoSeconds']::text[]
    and jsonb_typeof(declaration -> 'energy') = 'object'
    and (declaration -> 'energy') - array[
      'kwh', 'boundary', 'evidence', 'averageWatts', 'durationSeconds', 'idleWatts'
    ]::text[] = '{}'::jsonb
    and (declaration -> 'energy') ?& array[
      'kwh', 'boundary', 'evidence', 'averageWatts', 'durationSeconds', 'idleWatts'
    ]::text[]
    and declaration ->> 'normalizationVersion' = 'personal-ai-declaration-v1'
    and declaration ->> 'provider' in ('MANUAL', 'OPENAI', 'ANTHROPIC', 'GOOGLE', 'MISTRAL', 'OTHER')
    and declaration ->> 'source' in ('MANUAL', 'PROVIDER_EXPORT', 'PROVIDER_DASHBOARD', 'LOCAL_LOG')
    and declaration ->> 'provenance' in ('USER_DECLARED', 'PROVIDER_REPORTED', 'DEVICE_MEASURED')
    and declaration ->> 'granularity' in ('PER_REQUEST', 'AGGREGATE', 'UNKNOWN')
    and declaration ->> 'execution' in ('CLOUD', 'LOCAL')
    and declaration ->> 'access' in ('API', 'SUBSCRIPTION', 'LOCAL_OWNED', 'UNKNOWN')
    and (
      declaration ->> 'modelRaw' is null
      or (
        length(declaration ->> 'modelRaw') <= 80
        and declaration ->> 'modelRaw' ~ '^[A-Za-z0-9][A-Za-z0-9._+/-]*( [A-Za-z0-9][A-Za-z0-9._+/-]*){0,4}$'
        and declaration ->> 'modelRaw' !~* '^(sk|key|acct|account|org|proj)[-_]?[a-z0-9_-]{8,}$'
        and declaration ->> 'modelRaw' !~ '^[0-9]{8,}$'
        and declaration ->> 'modelRaw' !~* '^[a-f0-9]{8}-[a-f0-9-]{27,}$'
      )
    )
    and length(coalesce(declaration ->> 'modelCanonical', '')) <= 80
    and (
      declaration ->> 'operator' is null
      or (
        length(declaration ->> 'operator') <= 80
        and declaration ->> 'operator' ~ '^[A-Za-z0-9][A-Za-z0-9._+/-]*( [A-Za-z0-9][A-Za-z0-9._+/-]*){0,4}$'
        and declaration ->> 'operator' !~* '^(sk|key|acct|account|org|proj)[-_]?[a-z0-9_-]{8,}$'
        and declaration ->> 'operator' !~ '^[0-9]{8,}$'
        and declaration ->> 'operator' !~* '^[a-f0-9]{8}-[a-f0-9-]{27,}$'
      )
    )
    and length(coalesce(declaration ->> 'sourceVersion', '')) <= 80
    and (declaration ->> 'inferenceRegion' is null or declaration ->> 'inferenceRegion' = 'UNKNOWN' or length(declaration ->> 'inferenceRegion') = 2)
    and (
      not (declaration ? 'applicationName') or declaration -> 'applicationName' = 'null'::jsonb
      or (jsonb_typeof(declaration -> 'applicationName') = 'string'
        and length(declaration ->> 'applicationName') <= 80
        and declaration ->> 'applicationName' ~ '^[A-Za-z0-9][A-Za-z0-9._+/-]*( [A-Za-z0-9][A-Za-z0-9._+/-]*){0,4}$'
        and declaration ->> 'applicationName' !~* '^(sk|key|acct|account|org|proj)[-_]?[a-z0-9_-]{8,}$'
        and declaration ->> 'applicationName' !~ '^[0-9]{8,}$'
        and declaration ->> 'applicationName' !~* '^[a-f0-9]{8}-[a-f0-9-]{27,}$')
    )
    and (
      not (declaration ? 'professionalProfile') or declaration -> 'professionalProfile' = 'null'::jsonb
      or declaration ->> 'professionalProfile' in ('CODE', 'ECONOMY', 'ART', 'BIBLIOGRAPHY')
    )
    and (
      not (declaration ? 'modelReasoningLevel') or declaration -> 'modelReasoningLevel' = 'null'::jsonb
      or (jsonb_typeof(declaration -> 'modelReasoningLevel') = 'string'
        and length(declaration ->> 'modelReasoningLevel') <= 40)
    )
    and (
      (declaration -> 'periodStartUtc' = 'null'::jsonb and declaration -> 'periodEndUtc' = 'null'::jsonb
        and period_start_utc is null and period_end_utc is null)
      or (
        declaration ->> 'periodStartUtc' is not null and declaration ->> 'periodEndUtc' is not null
        and (declaration ->> 'periodStartUtc')::timestamptz = period_start_utc
        and (declaration ->> 'periodEndUtc')::timestamptz = period_end_utc
      )
    )
    and (
      not (declaration ? 'scenarioSelection')
      or (
        jsonb_typeof(declaration -> 'scenarioSelection') = 'object'
        and (declaration -> 'scenarioSelection') - array[
          'version', 'usageProfileId', 'usageProfileQualification', 'pue', 'pueQualification',
          'nativeReasoningLevel', 'nativeReasoningQualification'
        ]::text[] = '{}'::jsonb
        and (declaration -> 'scenarioSelection') ?& array[
          'version', 'usageProfileId', 'usageProfileQualification', 'pue', 'pueQualification',
          'nativeReasoningLevel', 'nativeReasoningQualification'
        ]::text[]
        and declaration #>> '{scenarioSelection,version}' = 'personal-ai-scenario-selection-v1'
        and declaration #>> '{scenarioSelection,usageProfileId}' in ('OBSERVED_RECONSTRUCTION', 'U1', 'U2', 'U3')
        and declaration #>> '{scenarioSelection,usageProfileQualification}' in ('OBSERVED', 'ASSUMPTION')
        and jsonb_typeof(declaration #> '{scenarioSelection,pue}') = 'number'
        and (declaration #>> '{scenarioSelection,pue}')::numeric between 1 and 5
        and declaration #>> '{scenarioSelection,pueQualification}' in ('DECLARED', 'ASSUMPTION')
        and (
          declaration #> '{scenarioSelection,nativeReasoningLevel}' = 'null'::jsonb
          or (jsonb_typeof(declaration #> '{scenarioSelection,nativeReasoningLevel}') = 'string'
            and length(declaration #>> '{scenarioSelection,nativeReasoningLevel}') <= 40)
        )
        and (
          (declaration #> '{scenarioSelection,nativeReasoningLevel}' = 'null'::jsonb
            and declaration #> '{scenarioSelection,nativeReasoningQualification}' = 'null'::jsonb)
          or (declaration #>> '{scenarioSelection,nativeReasoningLevel}' is not null
            and declaration #>> '{scenarioSelection,nativeReasoningQualification}' in ('DOCUMENTED', 'OBSERVED_NEEDS_API_CHECK', 'UNVERIFIED'))
        )
      )
    )
  );


-- Validate optional metadata without relaxing the historical declaration shape.
create function public.personal_ai_unified_metadata_valid(d jsonb)
returns boolean language plpgsql immutable
set search_path = pg_catalog
as $$
declare
  v jsonb;
  k text;
  item jsonb;
  fields text[] := array['inputUncached','cacheRead','cacheWrite','outputVisible','outputReasoning'];
begin
  if d ? 'tokenPercentages' then
    v := d -> 'tokenPercentages';
    if jsonb_typeof(v) <> 'object' or v - fields <> '{}'::jsonb
       or d ->> 'source' is distinct from 'MANUAL'
       or d ->> 'provenance' is distinct from 'USER_DECLARED' then return false; end if;
    for k in select jsonb_object_keys(v) loop
      if v -> k <> 'null'::jsonb then
        if jsonb_typeof(v -> k) <> 'number' then return false; end if;
        if (v ->> k)::numeric not between 0 and 100 then return false; end if;
      end if;
    end loop;
  end if;
  foreach k in array array['derivedTokenFields','hypotheticalTokenFields'] loop
    if d ? k then
      v := d -> k;
      if jsonb_typeof(v) <> 'array' or d ->> 'source' is distinct from 'MANUAL'
        or (k = 'hypotheticalTokenFields' and d ->> 'provenance' is distinct from 'USER_DECLARED')
        then return false; end if;
      if (select count(*) <> count(distinct value) from jsonb_array_elements(v)) then return false; end if;
      for item in select value from jsonb_array_elements(v) loop
        if jsonb_typeof(item) <> 'string' or not ((item #>> '{}') = any(
          case when k = 'derivedTokenFields' then array['inputUncached','cacheRead','cacheWrite'] else fields end))
          or coalesce(d -> 'tokens' -> (item #>> '{}'), 'null'::jsonb) = 'null'::jsonb
          then return false; end if;
      end loop;
    end if;
  end loop;
  if d ? 'physicalRefinement' then
    v := d -> 'physicalRefinement';
    if jsonb_typeof(v) <> 'object' or v - array['version','batchSize','kvPrecisionBits','allowReferenceShape','allowUniformContext','assumedContextTokens','contextDistribution'] <> '{}'::jsonb
      or not (v ?& array['version','batchSize','kvPrecisionBits','allowReferenceShape','allowUniformContext','assumedContextTokens'])
      or v ->> 'version' is distinct from 'cache-aware-v1'
      or jsonb_typeof(v -> 'allowReferenceShape') <> 'boolean' or jsonb_typeof(v -> 'allowUniformContext') <> 'boolean'
      or jsonb_typeof(v -> 'batchSize') <> 'number' or jsonb_typeof(v -> 'assumedContextTokens') <> 'number'
      or jsonb_typeof(v -> 'kvPrecisionBits') <> 'number' then return false; end if;
    if (v ->> 'batchSize')::numeric not between 1 and 1024
      or trunc((v ->> 'batchSize')::numeric) <> (v ->> 'batchSize')::numeric
      or (v ->> 'kvPrecisionBits')::numeric not in (4,8,16,32)
      or (v ->> 'assumedContextTokens')::numeric not between 1 and 9007199254740991
      or trunc((v ->> 'assumedContextTokens')::numeric) <> (v ->> 'assumedContextTokens')::numeric then return false; end if;
    if v ? 'contextDistribution' then
      if jsonb_typeof(v -> 'contextDistribution') <> 'array' then return false; end if;
      if jsonb_array_length(v -> 'contextDistribution') not between 1 and 200 then return false; end if;
      for item in select value from jsonb_array_elements(v -> 'contextDistribution') loop
        if jsonb_typeof(item) <> 'object' or item - array['inputTokens','outputTokens','requests'] <> '{}'::jsonb
          or not (item ?& array['inputTokens','outputTokens','requests'])
          or jsonb_typeof(item -> 'inputTokens') <> 'number' or jsonb_typeof(item -> 'requests') <> 'number'
          or jsonb_typeof(item -> 'outputTokens') not in ('number','null') then return false; end if;
        foreach k in array array['inputTokens','outputTokens','requests'] loop
          if item -> k <> 'null'::jsonb then
            if (item ->> k)::numeric not between (case when k = 'requests' then 1 else 0 end) and 9007199254740991
              or trunc((item ->> k)::numeric) <> (item ->> k)::numeric then return false; end if;
          end if;
        end loop;
      end loop;
    end if;
  end if;
  if d ? 'apiPricing' then
    v := d -> 'apiPricing';
    if jsonb_typeof(v) <> 'object' or v - array['operator','region','mode','timeBand','basis','priceAsOf','cacheKind','thinkingMode','cacheWrite1h','cacheTtl','cacheTokenHours','uniformRequestInputTokens','subscription','paid','extraUsage'] <> '{}'::jsonb
      or not (v ?& array['operator','region','mode','timeBand','basis','priceAsOf','cacheKind','thinkingMode','cacheWrite1h','cacheTtl','cacheTokenHours','uniformRequestInputTokens','subscription','paid'])
      then return false; end if;
    if jsonb_typeof(v -> 'region') <> 'string' or (v ->> 'region') !~ '^[A-Z_]{1,20}$'
      or coalesce(v ->> 'mode','') not in ('STANDARD','BATCH','FLEX','FAST','PRIORITY','ULTRAFAST')
      or coalesce(v ->> 'basis','') not in ('CURRENT_LIST','USAGE_PERIOD')
      or (v ->> 'timeBand' is not null and v ->> 'timeBand' not in ('PEAK','OFF_PEAK'))
      or (v ->> 'cacheKind' is not null and v ->> 'cacheKind' not in ('IMPLICIT','EXPLICIT'))
      or (v ->> 'thinkingMode' is not null and v ->> 'thinkingMode' not in ('THINKING','NON_THINKING'))
      or jsonb_typeof(v -> 'operator') not in ('string','null') or length(v ->> 'operator') > 120
      or jsonb_typeof(v -> 'cacheTtl') not in ('string','null') or length(v ->> 'cacheTtl') > 12
      or (v ->> 'priceAsOf' is not null and (v ->> 'priceAsOf') !~ '^\d{4}-\d{2}-\d{2}$')
      or (v ->> 'cacheTokenHours' is not null and (jsonb_typeof(v -> 'cacheTokenHours') <> 'string' or (v ->> 'cacheTokenHours') !~ '^\d{1,20}(\.\d{1,8})?$'))
      then return false; end if;
    foreach k in array array['cacheWrite1h','uniformRequestInputTokens'] loop
      if v -> k <> 'null'::jsonb then
        if jsonb_typeof(v -> k) <> 'number' then return false; end if;
        if (v ->> k)::numeric not between 0 and 9007199254740991 or trunc((v ->> k)::numeric) <> (v ->> k)::numeric then return false; end if;
      end if;
    end loop;
    foreach k in array array['subscription','paid'] loop
      item := v -> k;
      if item <> 'null'::jsonb then
        if jsonb_typeof(item) <> 'object' or item - array['amount','currency','tax'] <> '{}'::jsonb
          or not (item ?& array['amount','currency','tax']) or jsonb_typeof(item -> 'amount') <> 'string'
          or (item ->> 'amount') !~ '^\d{1,20}(\.\d{1,8})?$'
          or coalesce(item ->> 'currency','') not in ('USD','EUR','CNY')
          or coalesce(item ->> 'tax','') not in ('HT','TTC','UNKNOWN') then return false; end if;
      end if;
    end loop;
    if v ? 'extraUsage' then
      if jsonb_typeof(v -> 'extraUsage') <> 'array' then return false; end if;
      if jsonb_array_length(v -> 'extraUsage') > 100 then return false; end if;
      for item in select value from jsonb_array_elements(v -> 'extraUsage') loop
        if jsonb_typeof(item) <> 'object' or item - array['kind','quantity','unitPrice','currency','source'] <> '{}'::jsonb
          or not (item ?& array['kind','quantity','unitPrice','currency','source'])
          or coalesce(item ->> 'kind','') not in ('IMAGE_TOKENS','AUDIO_TOKENS','VIDEO_TOKENS','TOOL_CALLS')
          or coalesce(item ->> 'currency','') not in ('USD','EUR','CNY')
          or jsonb_typeof(item -> 'quantity') <> 'number' or jsonb_typeof(item -> 'unitPrice') <> 'string'
          or (item ->> 'unitPrice') !~ '^\d{1,20}(\.\d{1,8})?$'
          or jsonb_typeof(item -> 'source') <> 'string' or (item ->> 'source') !~ '^https://[^[:space:]]+' or length(item ->> 'source') > 500
          then return false; end if;
        if (item ->> 'quantity')::numeric not between 0 and 9007199254740991
          or trunc((item ->> 'quantity')::numeric) <> (item ->> 'quantity')::numeric then return false; end if;
      end loop;
    end if;
  end if;
  return true;
end;
$$;
revoke all on function public.personal_ai_unified_metadata_valid(jsonb) from public, anon;
grant execute on function public.personal_ai_unified_metadata_valid(jsonb) to authenticated, service_role;
alter table public.personal_ai_declarations add constraint personal_ai_unified_metadata_shape
  check (public.personal_ai_unified_metadata_valid(declaration) is true);
commit;
