begin;

select plan(41);

create temp table formalities_workflow_fixture (
  name text primary key,
  workflow jsonb not null
);
grant select on formalities_workflow_fixture to service_role;

insert into formalities_workflow_fixture (name, workflow)
values
(
  'complete_no_required',
  jsonb_build_object(
    'schemaVersion', 'action-formalities-workflow-v1',
    'contentVersion', 'qualification-v1',
    'trace', jsonb_build_object(
      'qualifiedAt', '2026-10-30T10:00:00Z',
      'rulesetVersion', 'rules-v1',
      'officialSourceIds', '[]'::jsonb,
      'officialSources', '[]'::jsonb,
      'verifiedOn', '2026-10-30',
      'actionDependencyFingerprint', 'canonical-v2:fixture',
      'determiningFacts', jsonb_build_object(
        'territory', jsonb_build_object('countryCode', 'FR', 'code', 'FR-75', 'label', 'Paris'),
        'publicSpace', 'unknown',
        'manager', jsonb_build_object('kind', 'unknown', 'label', null),
        'isCleanwalk', true,
        'isPublicRoadwayActivity', 'unknown',
        'isItinerant', 'unknown',
        'isClaiming', 'unknown',
        'hasInstallations', false,
        'requiresPhysicalOccupation', false,
        'localCustomaryUse', 'unknown',
        'largeCrowdOrComplexInstallations', 'unknown'
      ),
      'formalities', jsonb_build_array(
        jsonb_build_object('id', 'optional', 'requirementStatus', 'recommended', 'procedureKind', 'information_only', 'sourceId', null)
      )
    ),
    'progress', jsonb_build_array(
      jsonb_build_object('formalityId', 'optional', 'userStatus', 'not_started', 'contentVersion', 'qualification-v1', 'statusChangedAt', null, 'proof', null, 'active', true, 'validForQualification', true, 'invalidatedAt', null)
    )
  )
),
(
  'complete_required',
  jsonb_build_object(
    'schemaVersion', 'action-formalities-workflow-v1',
    'contentVersion', 'qualification-v1',
    'trace', jsonb_build_object(
      'qualifiedAt', '2026-10-30T10:00:00Z',
      'rulesetVersion', 'rules-v1',
      'officialSourceIds', '[]'::jsonb,
      'officialSources', '[]'::jsonb,
      'verifiedOn', '2026-10-30',
      'actionDependencyFingerprint', 'canonical-v2:fixture',
      'determiningFacts', jsonb_build_object(
        'territory', jsonb_build_object('countryCode', 'FR', 'code', 'FR-75', 'label', 'Paris'),
        'publicSpace', 'public_domain',
        'manager', jsonb_build_object('kind', 'paris_city', 'label', null),
        'isCleanwalk', true,
        'isPublicRoadwayActivity', false,
        'isItinerant', false,
        'isClaiming', false,
        'hasInstallations', true,
        'requiresPhysicalOccupation', true,
        'localCustomaryUse', false,
        'largeCrowdOrComplexInstallations', false
      ),
      'formalities', jsonb_build_array(
        jsonb_build_object('id', 'required', 'requirementStatus', 'required', 'procedureKind', 'city_aot', 'sourceId', null)
      )
    ),
    'progress', jsonb_build_array(
      jsonb_build_object('formalityId', 'required', 'userStatus', 'authorization_obtained', 'contentVersion', 'qualification-v1', 'statusChangedAt', '2026-10-30T10:00:00Z', 'proof', jsonb_build_object('kind', 'user_declared', 'reference', null, 'recordedAt', '2026-10-30T10:00:00Z'), 'active', true, 'validForQualification', true, 'invalidatedAt', null)
    )
  )
);

insert into formalities_workflow_fixture (name, workflow)
select
  'complete_required_with_historical',
  jsonb_set(
    workflow,
    '{progress}',
    (workflow -> 'progress') || jsonb_build_array(
      jsonb_build_object(
        'formalityId', 'removed-historical',
        'userStatus', 'sent',
        'contentVersion', 'qualification-v0',
        'statusChangedAt', '2026-10-29T10:00:00Z',
        'proof', jsonb_build_object(
          'kind', 'user_declared',
          'reference', null,
          'recordedAt', '2026-10-29T10:00:00Z'
        ),
        'active', false,
        'validForQualification', false,
        'invalidatedAt', '2026-10-30T10:00:00Z'
      )
    )
  )
from formalities_workflow_fixture
where name = 'complete_required';

select is(
  public.is_association_action_formalities_ready('{}'::jsonb),
  false,
  'an absent workflow is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    '{"formalitiesWorkflow":{"schemaVersion":"action-formalities-workflow-v1","contentVersion":"v1","progress":[]}}'::jsonb
  ),
  false,
  'a workflow without a trace is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    '{"formalitiesWorkflow":{"schemaVersion":"action-formalities-workflow-v1","contentVersion":"v1","trace":{"formalities":[42]},"progress":[]}}'::jsonb
  ),
  false,
  'a non-object formality entry is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    '{"formalitiesWorkflow":{"schemaVersion":"action-formalities-workflow-v1","contentVersion":"v1","trace":{"formalities":[]},"progress":[]}}'::jsonb
  ),
  false,
  'an incomplete trace without qualification metadata is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set((select workflow from formalities_workflow_fixture where name = 'complete_required'), '{progress,0,contentVersion}', '"stale-version"'::jsonb)
    )
  ),
  false,
  'a progress entry with a stale content version is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set((select workflow from formalities_workflow_fixture where name = 'complete_required'), '{progress,0,proof,recordedAt}', '"not-a-timestamp"'::jsonb)
    )
  ),
  false,
  'a proof with an invalid timestamp is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        (select workflow from formalities_workflow_fixture where name = 'complete_required'),
        '{progress}',
        jsonb_build_array(
          ((select workflow from formalities_workflow_fixture where name = 'complete_required') -> 'progress') -> 0,
          jsonb_set(
            jsonb_set(
              ((select workflow from formalities_workflow_fixture where name = 'complete_required') -> 'progress') -> 0,
              '{userStatus}',
              '"prepared"'::jsonb
            ),
            '{proof}',
            'null'::jsonb
          )
        )
      )
    )
  ),
  false,
  'contradictory duplicate progress entries are not ready in their original order'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        (select workflow from formalities_workflow_fixture where name = 'complete_required'),
        '{progress}',
        jsonb_build_array(
          jsonb_set(
            jsonb_set(
              ((select workflow from formalities_workflow_fixture where name = 'complete_required') -> 'progress') -> 0,
              '{userStatus}',
              '"prepared"'::jsonb
            ),
            '{proof}',
            'null'::jsonb
          ),
          ((select workflow from formalities_workflow_fixture where name = 'complete_required') -> 'progress') -> 0
        )
      )
    )
  ),
  false,
  'contradictory duplicate progress entries are not ready in reverse order'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        (select workflow from formalities_workflow_fixture where name = 'complete_required'),
        '{trace,formalities}',
        (((select workflow from formalities_workflow_fixture where name = 'complete_required') -> 'trace' -> 'formalities') ||
          jsonb_build_array(((select workflow from formalities_workflow_fixture where name = 'complete_required') -> 'trace' -> 'formalities') -> 0))
      )
    )
  ),
  false,
  'duplicate active formality identifiers are not ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object('formalitiesWorkflow', (select workflow from formalities_workflow_fixture where name = 'complete_no_required'))
  ),
  true,
  'a valid workflow with no required formality is ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set((select workflow from formalities_workflow_fixture where name = 'complete_no_required'), '{progress,0,userStatus}', '"prepared"'::jsonb)
    )
  ),
  true,
  'the legacy prepared status remains structurally readable when no required evidence is claimed'
);
select is(
  public.is_association_action_formalities_ready(
    '{"formalitiesWorkflow":{"schemaVersion":"action-formalities-workflow-v1","contentVersion":"v1","trace":{"formalities":[{"id":"required","requirementStatus":"required","procedureKind":"city_aot","sourceId":null}]},"progress":[{"formalityId":"required","userStatus":"prepared","contentVersion":"v1","statusChangedAt":null,"proof":null,"active":true,"validForQualification":true,"invalidatedAt":null}]}}'::jsonb
  ),
  false,
  'an unsent required formality is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    '{"formalitiesWorkflow":{"schemaVersion":"action-formalities-workflow-v1","contentVersion":"v1","trace":{"formalities":[{"id":"required","requirementStatus":"required","procedureKind":"city_aot","sourceId":null}]},"progress":[{"formalityId":"required","userStatus":"sent","contentVersion":"v1","statusChangedAt":null,"proof":null,"active":true,"validForQualification":true,"invalidatedAt":null}]}}'::jsonb
  ),
  false,
  'a sent required formality without proof is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    '{"formalitiesWorkflow":{"schemaVersion":"action-formalities-workflow-v1","contentVersion":"v1","trace":{"formalities":[{"id":"required","requirementStatus":"required","procedureKind":"city_aot","sourceId":null}]},"progress":[{"formalityId":"required","userStatus":"sent","contentVersion":"v1","statusChangedAt":null,"proof":{"kind":"nonsense","reference":null,"recordedAt":"2026-10-30T10:00:00Z"},"active":true,"validForQualification":true,"invalidatedAt":null}]}}'::jsonb
  ),
  false,
  'a proof with an invalid kind is not ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object('formalitiesWorkflow', (select workflow from formalities_workflow_fixture where name = 'complete_required'))
  ),
  true,
  'a declared authorization with an optional reference is ready'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        (select workflow from formalities_workflow_fixture where name = 'complete_required'),
        '{trace,formalities,0,procedureKind}',
        '"police_authorization"'::jsonb
      )
    )
  ),
  true,
  'a required police authorization uses the same authorization status as TypeScript'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        jsonb_set(
          (select workflow from formalities_workflow_fixture where name = 'complete_required'),
          '{trace,formalities,0,procedureKind}',
          '"police_declaration"'::jsonb
        ),
        '{progress,0,userStatus}',
        '"receipt_received"'::jsonb
      )
    )
  ),
  true,
  'a required police declaration accepts a received receipt'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        jsonb_set(
          (select workflow from formalities_workflow_fixture where name = 'complete_required'),
          '{trace,formalities,0,procedureKind}',
          '"city_aot"'::jsonb
        ),
        '{progress,0,userStatus}',
        '"receipt_received"'::jsonb
      )
    )
  ),
  false,
  'a receipt alone does not satisfy a required city authorization'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        jsonb_set(
          (select workflow from formalities_workflow_fixture where name = 'complete_required'),
          '{trace,formalities,0,procedureKind}',
          '"police_declaration"'::jsonb
        ),
        '{progress,0,userStatus}',
        '"sent"'::jsonb
      )
    )
  ),
  false,
  'the legacy sent status remains readable but is not a received declaration receipt'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        (select workflow from formalities_workflow_fixture where name = 'complete_required'),
        '{progress,0,userStatus}',
        '"refused"'::jsonb
      )
    )
  ),
  false,
  'a recorded refusal never satisfies a required authorization'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object('formalitiesWorkflow', (select workflow from formalities_workflow_fixture where name = 'complete_required_with_historical'))
  ),
  true,
  'a valid workflow with an inactive historical progress keeps its old content version'
);
select is(
  public.is_association_action_formalities_ready(
    jsonb_build_object(
      'formalitiesWorkflow',
      jsonb_set(
        (select workflow from formalities_workflow_fixture where name = 'complete_required_with_historical'),
        '{progress,1,proof,kind}',
        '"invalid"'::jsonb
      )
    )
  ),
  false,
  'an inactive historical progress remains subject to proof validation'
);
select ok(
  public.is_association_action_formalities_ready('{}'::jsonb) is not null,
  'the formalities helper is strictly boolean'
);

select ok(
  not has_function_privilege('anon', 'public.is_association_action_formalities_ready(jsonb)', 'EXECUTE'),
  'anon cannot execute the formalities helper'
);
select ok(
  not has_function_privilege('authenticated', 'public.is_association_action_formalities_ready(jsonb)', 'EXECUTE'),
  'authenticated cannot execute the formalities helper'
);
select ok(
  has_function_privilege('service_role', 'public.is_association_action_formalities_ready(jsonb)', 'EXECUTE'),
  'service_role retains the formalities helper'
);
select ok(
  not has_function_privilege('anon', 'public.decide_association_action_review(uuid, text, text, text, text, text, timestamptz)', 'EXECUTE'),
  'anon cannot execute the review decision RPC'
);
select ok(
  not has_function_privilege('authenticated', 'public.decide_association_action_review(uuid, text, text, text, text, text, timestamptz)', 'EXECUTE'),
  'authenticated cannot execute the review decision RPC'
);

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select public.decide_association_action_review(gen_random_uuid(), 'approve', 'anon', 'anon-op', 'not allowed')$$,
  '42501',
  null,
  'anon is rejected by the review decision RPC'
);
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"user"}', true);
select throws_ok(
  $$select public.decide_association_action_review(gen_random_uuid(), 'approve', 'user', 'authenticated-op', 'not allowed')$$,
  '42501',
  null,
  'authenticated is rejected by the review decision RPC'
);
reset role;

create temp table association_action_review_formality_fixture (
  invalid_action_id uuid not null,
  valid_action_id uuid not null
);
grant all on association_action_review_formality_fixture to service_role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role","sub":"fixture-service"}', true);

with invalid_action as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, organizer_name,
    organizer_type, action_phase, status, preparation_data,
    moderation_visibility, published_at
  , volunteers_count) values (
    'review-fixture-user', current_date, 'Fixture location', 'Fixture association',
    'association', 'pre_action', 'pending', '{}'::jsonb,
    'visible', null
  , 1) returning id
), valid_action as (
  insert into public.actions (
    created_by_clerk_id, action_date, location_label, organizer_name,
    organizer_type, action_phase, status, preparation_data,
    moderation_visibility, published_at
  , volunteers_count) values (
    'review-fixture-user', current_date, 'Fixture location', 'Fixture association',
    'association', 'pre_action', 'pending',
    jsonb_build_object('formalitiesWorkflow', (select workflow from formalities_workflow_fixture where name = 'complete_required_with_historical')),
    'visible', null
  , 1) returning id
)
insert into association_action_review_formality_fixture (invalid_action_id, valid_action_id)
select invalid_action.id, valid_action.id
from invalid_action cross join valid_action;

update public.actions
set review_state = 'pending_review'
where id in (
  select invalid_action_id from association_action_review_formality_fixture
  union all
  select valid_action_id from association_action_review_formality_fixture
);

select is(
  (public.decide_association_action_review(
    (select invalid_action_id from association_action_review_formality_fixture),
    'approve', 'reviewer', 'invalid-formalities-op', 'Invalid formalities fixture'
  ) ->> 'status'),
  'formalities_not_ready',
  'approval refuses an invalid workflow'
);
select is(
  (select review_state from public.actions where id = (select invalid_action_id from association_action_review_formality_fixture)),
  'pending_review',
  'invalid approval preserves review_state'
);
select ok(
  (select published_at from public.actions where id = (select invalid_action_id from association_action_review_formality_fixture)) is null,
  'invalid approval preserves published_at'
);
select is(
  (select count(*)::integer from public.app_notifications where user_id = 'review-fixture-user' and payload ->> 'actionId' = (select invalid_action_id::text from association_action_review_formality_fixture)),
  0,
  'invalid approval creates no success notification'
);

select is(
  (public.decide_association_action_review(
    (select valid_action_id from association_action_review_formality_fixture),
    'approve', 'reviewer', 'valid-formalities-op', 'Valid formalities fixture'
  ) ->> 'status'),
  'updated',
  'approval accepts a conforming proof'
);
select is(
  (select review_state from public.actions where id = (select valid_action_id from association_action_review_formality_fixture)),
  'approved',
  'valid approval persists approved review_state'
);
select ok(
  (select published_at from public.actions where id = (select valid_action_id from association_action_review_formality_fixture)) is not null,
  'valid approval publishes the action'
);
select is(
  (select count(*)::integer from public.app_notifications where user_id = 'review-fixture-user' and payload ->> 'actionId' = (select valid_action_id::text from association_action_review_formality_fixture)),
  1,
  'valid approval creates one notification'
);
select is(
  (public.decide_association_action_review(
    (select valid_action_id from association_action_review_formality_fixture),
    'approve', 'reviewer', 'valid-formalities-op', 'Valid formalities fixture'
  ) ->> 'status'),
  'unchanged',
  'the same operation is idempotent'
);
select is(
  (public.decide_association_action_review(
    (select valid_action_id from association_action_review_formality_fixture),
    'approve', 'reviewer', 'conflicting-formalities-op', 'Conflicting formalities fixture', 'pending_review'
  ) ->> 'status'),
  'conflict',
  'a stale expected state is rejected'
);
select is(
  (select count(*)::integer from public.app_notifications where user_id = 'review-fixture-user' and payload ->> 'actionId' = (select valid_action_id::text from association_action_review_formality_fixture)),
  1,
  'retry and conflict do not duplicate the success notification'
);

select * from finish();
rollback;
