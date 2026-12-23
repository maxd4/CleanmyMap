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
  "candidate-lifecycle": "Publication and artifact lifecycle protection",
  "canonical-workspaces": "Workspace configuration contract",
  "clerk-js-version": "Authentication dependency compatibility",
  "coverage": "Coverage threshold enforcement consumes coverage evidence",
  "data-display-governance": "Functional design-system contract",
  devcontainer: "Development environment configuration",
  "disclosure-governance": "Functional design-system contract",
  "doc-visuals": "Documentation asset rendering contract",
  "env-contract": "Environment configuration contract",
  "forms-governance": "Functional design-system contract",
  "formal-models": "Targeted TLA+ and TLC verification has its own bounded model evidence and is not a quality audit producer",
  "github-actions-security": "Security policy enforced by its owning workflow",
  "gitnexus-hygiene": "External index tooling hygiene",
  "icons-governance": "Functional design-system contract",
  "indicators-governance": "Functional design-system contract",
  "layout-governance": "Functional design-system contract",
  "learning-import-boundary": "Functional learning domain contract",
  "lockfile-policy": "Dependency integrity contract",
  "motion-governance": "Functional design-system contract",
  "node-version-contract": "Runtime compatibility contract",
  "overlays-governance": "Functional design-system contract",
  "page-header-governance": "Functional design-system contract",
  "public-e2e-artifact": "External E2E evidence integrity",
  "readable-typography": "Incremental UI typography contract",
  reception: "Publication reception of coverage and duplication evidence",
  "report-model-boundary": "Functional report model contract",
  "scientific-formula-version": "Scientific version contract",
  "semgrep-architecture": "Security scanner integration",
  "states-governance": "Functional design-system contract",
  "surface-governance": "Functional design-system contract",
  "utf8-fr-files": "Localized text encoding contract",
  "white-text-variants": "Functional design-system contract; text-colors is an alias",
});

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
  if (name === "audit:quality") return { kind: "canonical" };
  return null;
}
