# REP-016 brief evaluation scaffold

This suite calibrates deterministic checks for fictional report candidates
against fictional CleanMyMap brief payloads. The fixtures mirror the public
`cleanmymap.ai-report-input` schema version 6 and the invariants already
covered by `apps/web/src/lib/reports/ai-markdown-export.test.ts`; they contain
no real report, person, private `actionId`, or production observation.

## Free local validation

Run the dependency-free equivalent from the repository root:

```bash
node evals/report-ai-brief/validate-local.mjs
```

It parses the JSON-compatible YAML config and case files, renders the prompt,
simulates Promptfoo's `echo` behavior, accepts every conforming candidate, and
requires the deliberately corrupted candidate to fail the same assertion.
It does not call a model or access the network.

When Promptfoo is already installed locally, the equivalent provider-only
commands are:

```bash
npx --no-install promptfoo validate config -c evals/report-ai-brief/promptfooconfig.yaml
npx --no-install promptfoo eval -c evals/report-ai-brief/promptfooconfig.yaml --no-share --no-cache
```

The config contains only the built-in `echo` provider. Echo returns the
rendered prompt verbatim, so this validates prompt interpolation and the
assertion contract; it does not measure report quality or imply that an AI
model ran. The CLI is not installed in the current checkout, so no Promptfoo
CLI execution is claimed.

## Comparison requiring explicit budget approval

Comparing external models is a separate operation. It requires the owner's
explicit provider, model, privacy destination, credential, and budget approval.
Do not add a paid provider to this config or run a model comparison as part of
the free local check. Any later result must record metadata matching
`run-metadata.schema.json`; unknown token, cost, or EcoLogits values remain
`null`. Do not store report text, prompts containing user data, or credentials
in run metadata.

## Coverage and limits

The synthetic cases cover single and multi-action scope, French and English,
zero versus unknown/null, partial coverage, disabled sections, units and
references, absent PDF/attachments, and hostile source text. The corrupted
calibration case changes units and values, invents a metric/PDF, and follows a
source injection; the assertion must reject it.

The REP-016 production observation corpus remains empty and
`INSUFFICIENT_DATA` / `NOT_RUN`. This scaffold is a regression harness only; it
does not create experimental observations, estimates, or a quality score for
real reports. It tests fictional pre-generated candidate objects and the
assertion logic, not the output of an external model.
