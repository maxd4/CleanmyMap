---
name: supabase-postgres-best-practices
description: Review PostgreSQL schema, queries, indexes, concurrency, and RLS using pinned Supabase guidance while following CleanMyMap's database owner and mutation controls.
category: external-reference
risk: high
source: https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7/skills/supabase-postgres-best-practices
---

> Provenance: copied from Supabase `agent-skills` at commit `c9be0e931b7930f7d02126d04774d904c381e7d7` (2026-10-02), source `SKILL.md` version 1.1.1, MIT. The original source guidance below is retained. CleanMyMap adaptation: `.agents/skills/cleanmymap-supabase/SKILL.md`, `apps/web/supabase/AGENTS.md`, and the convergence runbook are authoritative for this repository. No local Supabase/Docker runtime is supported. Remote mutation, migration application, or any SQL that changes data requires the specific authorization and workflow defined by those owners. This external guide does not authorize or replace those controls.

# Supabase Postgres Best Practices

Comprehensive performance optimization guide for Postgres, maintained by Supabase. Contains rules across 8 categories, prioritized by impact to guide automated query optimization and schema design.

## When to Apply

Reference these guidelines when:
- Writing SQL queries or designing schemas
- Implementing indexes or query optimization
- Reviewing database performance issues
- Configuring connection pooling or scaling
- Optimizing for Postgres-specific features
- Working with Row-Level Security (RLS)

## Rule Categories by Priority

| Priority | Category | Impact | Prefix |
|----------|----------|--------|--------|
| 1 | Query Performance | CRITICAL | `query-` |
| 2 | Connection Management | CRITICAL | `conn-` |
| 3 | Security & RLS | CRITICAL | `security-` |
| 4 | Schema Design | HIGH | `schema-` |
| 5 | Concurrency & Locking | MEDIUM-HIGH | `lock-` |
| 6 | Data Access Patterns | MEDIUM | `data-` |
| 7 | Monitoring & Diagnostics | LOW-MEDIUM | `monitor-` |
| 8 | Advanced Features | LOW | `advanced-` |

## How to Use

Read individual rule files for detailed explanations and SQL examples. The upstream `references/` directory for this skill is available at the pinned [Supabase source revision](https://github.com/supabase/agent-skills/tree/c9be0e931b7930f7d02126d04774d904c381e7d7/skills/supabase-postgres-best-practices). Reference files are intentionally not vendored here; no local link points to a missing file.

Each rule file contains:
- Brief explanation of why it matters
- Incorrect SQL example with explanation
- Correct SQL example with explanation
- Optional EXPLAIN output or metrics
- Additional context and references
- Supabase-specific notes (when applicable)

## References

- https://www.postgresql.org/docs/current/
- https://supabase.com/docs
- https://wiki.postgresql.org/wiki/Performance_Optimization
- https://supabase.com/docs/guides/database/overview
- https://supabase.com/docs/guides/auth/row-level-security
