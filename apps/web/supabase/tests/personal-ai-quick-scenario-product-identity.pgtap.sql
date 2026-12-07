begin;

select plan(8);

select ok(not has_function_privilege('authenticated', 'public.personal_ai_product_identity(text,jsonb)', 'EXECUTE'),
  'quick-scenario product identity resolver remains private');
select ok(not has_function_privilege('authenticated', 'public.personal_ai_declarations_may_overlap(text,timestamptz,timestamptz,jsonb,jsonb,text,timestamptz,timestamptz,jsonb,jsonb)', 'EXECUTE'),
  'overlap predicate remains private');

select ok(not public.personal_ai_declarations_may_overlap(
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null,"quickScenario":{"chatbot":"CHATGPT"}}'::jsonb, '{}'::jsonb,
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":"organization-usage-completions"}'::jsonb, '{}'::jsonb
), 'ChatGPT scenario does not conflict with OpenAI API import for the same period');

select ok(public.personal_ai_declarations_may_overlap(
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null,"quickScenario":{"chatbot":"CHATGPT"}}'::jsonb, '{}'::jsonb,
  'OTHER', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":"codex-rollout-jsonl-cumulative-reset"}'::jsonb, '{}'::jsonb
), 'ChatGPT scenario overlaps Codex allocation in the same period');

select ok(not public.personal_ai_declarations_may_overlap(
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null,"quickScenario":{"chatbot":"CHATGPT"}}'::jsonb, '{}'::jsonb,
  'OTHER', '2026-04-01T00:00:00Z', '2026-05-01T00:00:00Z',
  '{"sourceVersion":"codex-rollout-jsonl-cumulative-reset"}'::jsonb, '{}'::jsonb
), 'adjacent half-open periods do not overlap');

select ok(not public.personal_ai_declarations_may_overlap(
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null}'::jsonb, '{}'::jsonb,
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":"organization-usage-completions"}'::jsonb, '{}'::jsonb
), 'historical provider-only declaration remains unknown instead of becoming API');

select ok(not public.personal_ai_declarations_may_overlap(
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null}'::jsonb, '{}'::jsonb,
  'OTHER', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":"codex-rollout-jsonl-cumulative-reset"}'::jsonb, '{}'::jsonb
), 'historical provider-only declaration is not relabeled as Codex');

select ok(public.personal_ai_declarations_may_overlap(
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null}'::jsonb, '{}'::jsonb,
  'OPENAI', '2026-03-01T00:00:00Z', '2026-04-01T00:00:00Z',
  '{"sourceVersion":null}'::jsonb, '{}'::jsonb
), 'matching historical unknown identities remain comparable without inventing a product');

select * from finish();
rollback;
