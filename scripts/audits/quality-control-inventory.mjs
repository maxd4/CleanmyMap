// Native owners are shared by npm aliases and the canonical quality producers.
// Paths identify the implementation, not a second invocation of the check.
const check = (name) => `scripts/checks/${name}.mjs`;
const report = (name) => `scripts/reports/${name}.mjs`;
const audit = (name) => `scripts/audits/${name}.mjs`;
const route = (owner, commands = [], evidence = "native-report") => Object.freeze({ owner, commands, evidence });

export const QUALITY_CONTROL_ROUTES = Object.freeze({
  inventory: route(check("repository-view"), [], "git-tree"),
  "import-graph": route(report("generate-architecture-import-graph"), [], "shared-graph"),
  "architecture-boundary": route(check("check-architecture-import-boundary"), ["check:architecture-import-boundary"]),
  "public-facades": route(check("check-9c-public-facades"), ["check:9c-public-facades"]),
  "root-hygiene": route(check("check-root-file-hygiene"), ["check:root-files"]),
  "stack-doc-drift": route(check("check-stack-doc-drift"), ["check:stack-doc-drift"]),
  "scope-integrity": route(audit("scope-integrity-diagnostic")),
  "file-naming": route(check("check-file-naming"), ["check:file-naming"]),
  "path-integrity": route(check("check-path-integrity"), ["check:path-integrity"]),
  cycles: route(check("check-cycles"), ["quality:cycles"]),
  structure: route(report("quality-structure"), ["quality:structure"]),
  modularity: route(report("generate-modularity-radar"), ["report:modularity:write"], "derived"),
  "top-heavy": route(check("check-top-heavy-files"), ["quality:top-heavy"]),
  "dead-code": route(check("dead-code-policy"), ["quality:dead-code"]),
  "over-fragmentation": route(audit("over-fragmentation-diagnostic"), ["audit:over-fragmentation"], "native-report"),
  duplication: route(check("check-duplication"), ["quality:duplication"]),
  complexity: route(check("check-complexity-policy"), ["quality:complexity"]),
  maintainability: route(check("check-maintainability"), ["quality:maintainability"]),
  "type-safety": route(check("check-type-safety"), ["quality:type-safety"]),
  "workspace-lint": route(check("check-workspace-lint"), ["lint", "mobile:lint"]),
  hotspots: route(report("quality-audit-signals"), [], "derived"),
  coverage: route(check("check-coverage-insights"), ["quality:coverage", "quality:mobile-coverage"], "attested-coverage"),
  "module-test-metrics": route(report("generate-module-test-metrics"), ["quality:module-test-metrics"], "exact-sha"),
  "identical-tests": route(check("reception-gate"), [], "native-report"),
  mutation: route(check("check-mutation"), ["quality:mutation"], "exact-sha"),
  testability: route(report("quality-audit-signals"), [], "derived"),
  "coverage-duplication": route(audit("coverage-duplication-diagnostic"), [], "derived"),
  "ui-density": route(audit("ui-density")),
  "documentation-maintainability": route(audit("documentation-maintainability")),
  "documentation-governance": route(check("check-documentation-governance"), ["check:doc-governance"]),
  "reference-drift": route(audit("documentation-maintainability"), [], "derived"),
  "route-drift": route(check("check-pages-site-route-drift"), ["check:pages-site-drift"]),
  "quality-integrity": route(audit("quality-audit-producers"), [], "derived"),
  "debt-prioritization": route(audit("quality-audit-producers"), [], "derived"),
});

// These checks have their own acceptance contracts. The quality engine does
// not rerun them as a substitute for their owning validation or evidence.
export const QUALITY_CONTROL_EXCLUSIONS = Object.freeze({
  "actions-data-contract-boundary": "Functional domain data contract",
  "actions-governance": "Functional design-system contract",
  "agent-governance": "Included in documentation-governance",
  "agent-skills": "Repository agent tooling contract, invoked by doc-governance",
  "api-route-registries": "Pre-push API route boundary check for route inventories, the Vercel baseline, and authorization contracts; not a quality audit producer",
  "bundle-hotspots": "Informational client bundle import scan with an opt-in strict verdict",
  "candidate-lifecycle": "Publication and artifact lifecycle protection",
  "canonical-workspaces": "Workspace configuration contract",
  "clerk-js-version": "Authentication dependency compatibility",
  "coverage": "Coverage threshold enforcement consumes coverage evidence",
  "data-display-governance": "Functional design-system contract",
  "db-drift": "Read-only migration drift projection delegated to the Supabase preflight and pgTAP inventory owners",
  devcontainer: "Development environment configuration",
  "disclosure-governance": "Functional design-system contract",
  "doc-visuals": "Documentation asset rendering contract",
  "env-contract": "Environment configuration contract",
  "env-health": "Environment health and readiness check with its own acceptance contract",
  "forms-governance": "Functional design-system contract",
  "formal-models": "Targeted TLA+ and TLC verification has its own bounded model evidence and is not a quality audit producer",
  "github-actions-security": "Security policy enforced by its owning workflow",
  "gitnexus-hygiene": "External index tooling hygiene",
  "icons-governance": "Functional design-system contract",
  "i18n-drift": "Informational FR/EN key parity and French UI grammar scan with an opt-in strict verdict",
  "indicators-governance": "Functional design-system contract",
  "layout-governance": "Functional design-system contract",
  "learning-import-boundary": "Functional learning domain contract",
  "lockfile-policy": "Dependency integrity contract",
  "lot-quality-delta": "Targeted per-lot quality delta guard with its own acceptance contract",
  "motion-governance": "Functional design-system contract",
  "node-version-contract": "Runtime compatibility contract",
  "overlays-governance": "Functional design-system contract",
  "page-header-governance": "Functional design-system contract",
  "public-e2e-artifact": "External E2E evidence integrity",
  "quality-gaming": "Consultative targeted anti-gaming review; not a gate or hook",
  "publish-readiness": "Read-only local preflight for exact-file whitespace, risky paths and new API route contracts",
  "readable-typography": "Incremental UI typography contract",
  reception: "Publication reception of coverage and duplication evidence",
  "report-model-boundary": "Functional report model contract",
  "rls-coverage": "Informational static table, RLS, browser grant, policy and pgTAP coverage matrix",
  "runtime-entrypoints": "Scheduled and asynchronous entrypoint security hygiene with its own acceptance contract",
  "scientific-formula-version": "Scientific version contract",
  "semgrep-architecture": "Security scanner integration",
  "states-governance": "Functional design-system contract",
  "surface-governance": "Functional design-system contract",
  "ui-copy-jargon": "Consultative UI wording scan; non-blocking advisory debt",
  "utf8-fr-files": "Localized text encoding contract",
  "white-text-variants": "Functional design-system contract; text-colors is an alias",
});

// Quality Full does not launch these specialized workflows. It exports their
// owner, invocation and report location as a reference-only inventory so an
// absent result cannot be mistaken for a successful scan.
export const QUALITY_SPECIALIZED_CONTROL_REFERENCES = Object.freeze([
  { id: "codeql", tool: "CodeQL", owner: ".github/workflows/codeql.yml", command: "GitHub Actions: CodeQL Analysis", report: "GitHub Code Scanning SARIF", mode: "CI / scheduled" },
  { id: "semgrep", tool: "Semgrep", owner: "scripts/checks/check-semgrep-architecture.mjs", command: "npm run check:semgrep", report: "GitHub Actions security evidence and SARIF", mode: "CI / DEVELOPMENT when relevant" },
  { id: "sonarqube", tool: "SonarQube Cloud", owner: ".github/workflows/sonarqube-manual.yml", command: "workflow_dispatch: SonarQube", report: "SonarQube Cloud project; artifacts/sonarqube-manifest.json", mode: "manual / external" },
  { id: "playwright", tool: "Playwright", owner: "playwright.config.ts", command: "npm run test:e2e", report: "artifacts/ci/playwright-diagnostics/<sha>/<execution-id>.json", mode: "E2E policy; separate run", e2e: true },
  { id: "maestro", tool: "Maestro", owner: "apps/mobile/scripts/maestro-e2e.mjs", command: "npm run mobile:maestro:e2e -- --platform=<android|ios> --suite=<authenticated|signed-out>", report: "Maestro CLI output for the selected device and suite", mode: "device E2E policy; separate run", e2e: true },
  { id: "k6", tool: "k6", owner: "scripts/performance/k6-uptime.js", command: "npm run audit:vercel -- k6-uptime", report: "artifacts/audit-exports/latest/vercel-k6-uptime.zip", mode: "explicit bounded localhost-only performance audit" },
  { id: "vitest", tool: "Vitest", owner: "apps/web/vitest.config.mts; apps/mobile/vitest.config.ts", command: "npm test; npm run mobile:test", report: "Vitest output and candidate-bound coverage evidence", mode: "DEVELOPMENT / FULL / CI" },
  { id: "typescript", tool: "TypeScript compiler", owner: "apps/web/tsconfig.json; apps/web/tsconfig.runtime.json; apps/web/tsconfig.tests-app.json; apps/web/tsconfig.tests-components.json; apps/web/tsconfig.tests-lib.json; apps/web/tsconfig.tests-other.json; apps/mobile/tsconfig.json", command: "npm run typecheck; npm run mobile:typecheck", report: "TypeScript typecheck job output", mode: "DEVELOPMENT / FULL / CI" },
  { id: "pytest", tool: "pytest + coverage.py", owner: "maintenance/python/pytest.ini; scripts/ci/run-python-coverage.mjs", command: "npm run test:coverage:python", report: "maintenance/python/coverage.xml and candidate-bound evidence", mode: "DEVELOPMENT / FULL / CI" },
  { id: "stryker", tool: "Stryker", owner: "apps/web/stryker.config.mjs", command: "npm run quality:mutation", report: "artifacts/quality-hardening/mutation/stryker-report.json", mode: "bounded Web mutation run" },
  { id: "ruff", tool: "Ruff", owner: "maintenance/python/ruff.toml", command: "CI quality-static Python lint job", report: "artifacts/ci/quality-static/ruff-global.sarif", mode: "CI" },
  { id: "pip-audit", tool: "pip-audit", owner: "maintenance/python/requirements-pip-audit.txt", command: "CI dependency-audit job", report: "artifacts/ci/security-evidence/dependency-advisory/evidence.json", mode: "CI" },
  { id: "dependency-review", tool: "GitHub Dependency Review", owner: ".github/workflows/ci.yml", command: "pull_request dependency-review job", report: "GitHub Actions check result", mode: "pull request" },
  { id: "gitnexus", tool: "GitNexus", owner: "scripts/audits/audit-gitnexus.mjs", command: "npm run audit:gitnexus; npm run audit:gitnexus:cycles", report: "specialized GitNexus audit report", mode: "explicit external index audit" },
  { id: "oxlint", tool: "Oxlint", owner: "scripts/benchmarks/lint-typed-oxlint.mjs", command: "npm run lint:typed:oxlint", report: "benchmark JSON/SARIF under the requested output path", mode: "informational parity benchmark; not a gate" },
  { id: "axe", tool: "axe-core", owner: "e2e/accessibility-axe.ts", command: "Playwright accessibility scenarios", report: "Playwright attachment and browser diagnostic", mode: "E2E policy; separate run", e2e: true },
  { id: "zap", tool: "OWASP ZAP baseline", owner: ".github/workflows/dast-zap-baseline.yml", command: "GitHub Actions: DAST ZAP baseline", report: "GitHub Actions zap-baseline-report artifact", mode: "staging DAST workflow" },
  { id: "tlc", tool: "TLA+ / TLC", owner: "scripts/checks/check-formal-models.mjs", command: "npm run quality:formal", report: "bounded model-checking output", mode: "explicit bounded formal check" },
  { id: "postgresql-pgtap", tool: "PostgreSQL / pgTAP", owner: "apps/web/supabase/tests/*.pgtap.sql", command: "protected SQL proof workflows", report: "SQL proof manifests and workflow artifacts", mode: "authorized isolated database proof" },
]);

export const QUALITY_REPOSITORY_AUDIT_OPERATIONS = Object.freeze({
  architecture: { producers: ["import-graph", "architecture-boundary", "structure"] },
  "import-graph": { producers: ["import-graph"] },
  modularity: { producers: ["modularity"] },
  documentation: { producers: ["documentation-maintainability"] },
  "route-drift": { producers: ["route-drift"] },
  "dead-code": { producers: ["dead-code"], note: "Raw Knip output is governed by the dead-code policy in the quality engine" },
  "heavy-files": { exclusion: "Exploratory file report; top-heavy owns the size policy" },
  tree: { exclusion: "Repository layout inventory; scope-integrity owns quality scope" },
  "tree-self-test": { exclusion: "Validation of the repository inventory tool" },
});

export const QUALITY_COMMAND_DISPOSITIONS = Object.freeze({
  "check:ui-copy-jargon": "Consultative UI wording scan; non-blocking advisory debt",
  "check:db-drift": "Read-only projection using the canonical Supabase migration preflight and pgTAP inventory",
  "check:publish-readiness": "Read-only local preflight for exact-file whitespace, risky paths and new API route contracts",
  "quality:gaming": "Consultative targeted anti-gaming review; not a gate or hook",
  "quality:formal": "On-demand bounded TLC model checking; its model files and execution evidence are documented separately and are not part of CI quality profiles",
  "lint:audit": "Diagnostic grouping of Web ESLint output with its own warning limit; workspace-lint owns the workspace policy",
  "lint:typed:oxlint": "Benchmark of an alternative lint engine",
  "query:architecture-import-graph": "Query interface for the shared import graph",
  "report:quality-index": "Report and query projection of existing quality evidence",
  "modularize:report": "Exploratory modularization report",
  "checks:development": "Development validation orchestration",
  "checks:changed": "Alias of development validation orchestration",
  "checks:full": "Full validation orchestration",
  "checks:global": "Alias of full validation orchestration",
  checks: "Alias of full validation orchestration",
});

// These audit entry points have independent owners and evidence contracts.
// The repository dispatcher is mapped separately above.
export const QUALITY_AUDIT_DISPOSITIONS = Object.freeze({
  "audit:runtime-hazards": { kind: "diagnostic", reason: "Informational static runtime hazard scan; no gate or threshold" },
  "audit:rls-coverage": { kind: "diagnostic", reason: "Informational static RLS, browser grant, policy and pgTAP coverage matrix" },
  "audit:gitnexus": { kind: "external", reason: "External graph index; import-graph owns canonical source analysis" },
  "audit:gitnexus:cycles": { kind: "external", reason: "External graph diagnostic; cycles owns the canonical gate" },
  "audit:vercel": { kind: "external", reason: "Platform cost and quota evidence" },
  "audit:security": { kind: "external", reason: "Security audit with its own acceptance contract" },
  "audit:supabase": { kind: "functional", reason: "Database security and schema contract" },
  "audit:sql-catalog": { kind: "functional", reason: "SQL catalog contract" },
  "audit:supabase-migration-trees": { kind: "functional", reason: "Migration tree contract and CI evidence" },
  "audit:product": { kind: "functional", reason: "Product surface contract" },
  "audit:science": { kind: "functional", reason: "Scientific contract" },
  "audit:mobile-api-discovery": { kind: "diagnostic", reason: "Mobile API discovery report" },
  "audit:operations-discovery": { kind: "diagnostic", reason: "Operations discovery report" },
  "audit:repository-tree": { kind: "diagnostic", reason: "Repository inventory; scope-integrity owns quality scope" },
  "audit:repository-tree:self-test": { kind: "functional", reason: "Self-test of the repository inventory tool" },
});

export function classifyQualityOwner(owner) {
  const producers = Object.values(QUALITY_CONTROL_ROUTES).filter((entry) => entry.owner === owner);
  if (producers.length) return { kind: "quality", owners: producers.map((entry) => entry.owner) };
  const check = /^scripts\/checks\/check-([\w-]+)\.mjs$/.exec(owner)?.[1];
  if (check && QUALITY_CONTROL_EXCLUSIONS[check]) return { kind: "excluded", reason: QUALITY_CONTROL_EXCLUSIONS[check] };
  return null;
}

export function classifyQualityCommand(name, command) {
  const explicit = Object.entries(QUALITY_CONTROL_ROUTES).find(([, entry]) => entry.commands.includes(name));
  if (explicit) return { kind: "quality", producer: explicit[0] };
  if (QUALITY_COMMAND_DISPOSITIONS[name]) return { kind: "excluded", reason: QUALITY_COMMAND_DISPOSITIONS[name] };
  if (QUALITY_AUDIT_DISPOSITIONS[name]) return QUALITY_AUDIT_DISPOSITIONS[name];
  if (name === "audit:repository") return { kind: "dispatcher", operations: QUALITY_REPOSITORY_AUDIT_OPERATIONS };
  const native = command.match(/scripts\/checks\/check-([\w-]+)\.mjs/)?.[1];
  if (native && QUALITY_CONTROL_EXCLUSIONS[native]) {
    return { kind: "excluded", reason: QUALITY_CONTROL_EXCLUSIONS[native] };
  }
  if (native) {
    const owner = `scripts/checks/check-${native}.mjs`;
    const match = Object.entries(QUALITY_CONTROL_ROUTES).find(([, entry]) => entry.owner === owner);
    if (match) return { kind: "quality", producer: match[0] };
  }
  if (name === "check:text-colors") return { kind: "excluded", reason: QUALITY_CONTROL_EXCLUSIONS["white-text-variants"] };
  if (name === "quality:vercel-quota:write-baseline") return { kind: "excluded", reason: "Platform cost baseline maintenance" };
  if (name === "check:vercel-quota") return { kind: "excluded", reason: "Platform cost policy with its own evidence" };
  if (name === "check:security-deception") return { kind: "excluded", reason: "Security policy enforced by its owner" };
  if (name === "audit:quality" || name === "quality:scope") return { kind: "canonical" };
  return null;
}
