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
      'professionalProfile', 'modelReasoningLevel'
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

commit;
