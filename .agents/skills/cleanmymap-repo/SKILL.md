---
name: cleanmymap-repo
description: "Use when working in the CleanMyMap repository and its scoped code, tests, documentation, or data."
category: repository
risk: safe
source: local
tags: "[cleanmymap, repository, governance]"
---

# CleanMyMap repository

Les règles universelles R01–R06 sont définies uniquement dans
[`AGENTS.md`](../../../AGENTS.md), autorité unique. Ce skill n'ajoute pas de
second workflow. Begin a meaningful session
with `npm run session:compact` (or use bootstrap and budget separately); close it with
`npm run session:close` (local and ignored by default; add `--shared` only for
active cross-session blockers or risks) using the contract in
[`agent-memory-governance.md`](../../../documentation/operations/agent-memory-governance.md).

For a task, inspect current Git state and the applicable scoped instructions;
read the actual owner contract, implementation, consumers and relevant tests.
Discover sources in the current checkout with `rg` or `git grep`, then read
the owning files directly and follow the progressive N0–N5 context retrieval
in [`agent-memory-governance.md`](../../../documentation/operations/agent-memory-governance.md).
QMD is retired for this repository. Do not invoke it, update its index, embed
vectors, or recreate its index. Apply
[`validation-execution-guardrails.md`](../../../documentation/development/validation-execution-guardrails.md)
to test scope, evidence reuse, retries and final-candidate validation.

For Git/index attribution and publication, use the mechanisms in
[`scripts/AGENTS.md`](../../../scripts/AGENTS.md) and `npm run publish:main`.
Preserve foreign changes and use only the exact attributed patch. Report
observed validation and publication states; never infer success from a plan,
commit, partial result or missing evidence.
