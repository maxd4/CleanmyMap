import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { QUALITY_CATALOG, QUALITY_PROFILES, executeQualityPlan, planQualityAudit } from "./quality-audit-catalog.mjs";
import { QUALITY_AUDIT_DISPOSITIONS, QUALITY_CONTROL_EXCLUSIONS, QUALITY_CONTROL_ROUTES, QUALITY_REPOSITORY_AUDIT_OPERATIONS, QUALITY_COMMAND_DISPOSITIONS, QUALITY_SPECIALIZED_CONTROL_REFERENCES, classifyQualityCommand, classifyQualityOwner } from "./quality-control-inventory.mjs";
import { consolidateQualityResults, createQualityProducers, parseQualitySelectors, producerFindings } from "./quality-audit-producers.mjs";
import { findPublicFacadeViolations } from "../checks/check-9c-public-facades.mjs";
import { runWorkspaceLint, workspaceLintPath } from "../checks/check-workspace-lint.mjs";
import { AUDIT_FAMILIES } from "./audit-family.mjs";

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("every catalog entry resolves to an existing native owner and every check has a disposition", () => {
  const scripts = JSON.parse(read("package.json")).scripts;
  assert.equal(QUALITY_CATALOG["over-fragmentation"].policy, "informational");
  assert.equal(QUALITY_CATALOG["over-fragmentation"].nativeControl.owner, "scripts/audits/over-fragmentation-diagnostic.mjs");
  assert.equal(classifyQualityCommand("audit:over-fragmentation", scripts["audit:over-fragmentation"]).producer, "over-fragmentation");
  assert.deepEqual(classifyQualityOwner("scripts/checks/check-env-health.mjs"), {
    kind: "excluded",
    reason: "Environment health and readiness check with its own acceptance contract",
  });
  assert.deepEqual(classifyQualityCommand("check:env-health", scripts["check:env-health"]), {
    kind: "excluded",
    reason: "Environment health and readiness check with its own acceptance contract",
  });
  assert.deepEqual(classifyQualityCommand("audit:runtime-hazards", scripts["audit:runtime-hazards"]), {
    kind: "diagnostic",
    reason: "Informational static runtime hazard scan; no gate or threshold",
  });
  const auditsDoc = read("documentation/development/testing-quality-audits.md");
  const scriptsAgents = read("scripts/AGENTS.md");
  assert.ok(auditsDoc.includes("## Cahier des charges d’une nouvelle commande `check:*` ou `audit:*`"));
  assert.ok(auditsDoc.includes("npm run check:env-health"));
  assert.ok(auditsDoc.includes("npm run audit:over-fragmentation"));
  assert.ok(scriptsAgents.includes("cahier-des-charges-dune-nouvelle-commande-check-ou-audit"));
  assert.deepEqual(classifyQualityCommand("quality:scope", scripts["quality:scope"]),
    classifyQualityCommand("audit:quality", scripts["audit:quality"]));
  assert.deepEqual(classifyQualityOwner("scripts/checks/check-quality-gaming.mjs"), {
    kind: "excluded",
    reason: "Consultative targeted anti-gaming review; not a gate or hook",
  });
  assert.deepEqual(classifyQualityCommand("quality:gaming", scripts["quality:gaming"]), {
    kind: "excluded",
    reason: "Consultative targeted anti-gaming review; not a gate or hook",
  });
  assert.deepEqual(classifyQualityOwner("scripts/checks/check-ui-copy-jargon.mjs"), {
    kind: "excluded",
    reason: "Consultative UI wording scan; non-blocking advisory debt",
  });
  assert.deepEqual(classifyQualityCommand("check:ui-copy-jargon", scripts["check:ui-copy-jargon"]), {
    kind: "excluded",
    reason: "Consultative UI wording scan; non-blocking advisory debt",
  });
  assert.deepEqual(Object.keys(QUALITY_CONTROL_ROUTES).sort(), Object.keys(QUALITY_CATALOG).sort());
  for (const [id, route] of Object.entries(QUALITY_CONTROL_ROUTES)) {
    assert.ok(fs.existsSync(path.join(root, route.owner)), `${id}: ${route.owner}`);
    assert.equal(QUALITY_CATALOG[id].nativeControl, route);
    const documentedRow = read("documentation/development/quality-audit-control-inventory.md")
      .split(/\r?\n/)
      .find((line) => line.startsWith(`| \`${id}\` |`));
    assert.ok(documentedRow, id);
    assert.ok(documentedRow.split("|")[2].split(",").map((owner) => owner.trim()).includes(`\`${route.owner}\``), id);
  }
  assert.deepEqual(Object.keys(QUALITY_REPOSITORY_AUDIT_OPERATIONS).sort(), Object.keys(AUDIT_FAMILIES.repository).sort());
  for (const operation of Object.values(QUALITY_REPOSITORY_AUDIT_OPERATIONS)) {
    for (const id of operation.producers ?? []) assert.ok(QUALITY_CATALOG[id], id);
    assert.ok(operation.producers?.length || operation.exclusion);
  }
  for (const name of Object.keys(QUALITY_COMMAND_DISPOSITIONS)) assert.ok(scripts[name], name);
  for (const file of fs.readdirSync(path.join(root, "scripts/checks"))) {
    if (!/^check-.*(?<!\.test)\.mjs$/.test(file)) continue;
    const owner = `scripts/checks/${file}`;
    const id = file.slice(6, -4);
    assert.ok(Object.values(QUALITY_CONTROL_ROUTES).some((entry) => entry.owner === owner)
      || QUALITY_CONTROL_EXCLUSIONS[id], `Unclassified native check: ${file}`);
  }
  for (const [name, command] of Object.entries(scripts)) {
    if (!/^(check:|quality:|audit:)/.test(name)) continue;
    assert.ok(classifyQualityCommand(name, command), `Unclassified npm command: ${name}`);
  }
  for (const [name, disposition] of Object.entries(QUALITY_AUDIT_DISPOSITIONS)) {
    assert.ok(scripts[name], name);
    assert.ok(["external", "functional", "diagnostic"].includes(disposition.kind) && disposition.reason, name);
  }
  const commandOwners = new Map();
  for (const [id, route] of Object.entries(QUALITY_CONTROL_ROUTES)) {
    for (const name of route.commands) {
      assert.ok(!commandOwners.has(name), `Duplicate quality command: ${name}`);
      commandOwners.set(name, id);
      assert.ok(scripts[name], `${id}: missing ${name}`);
      assert.equal(classifyQualityCommand(name, scripts[name]).producer, id);
    }
  }
});

test("Quality Full specialized references have unique identities and explicit report locations", () => {
  const ids = QUALITY_SPECIALIZED_CONTROL_REFERENCES.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (const reference of QUALITY_SPECIALIZED_CONTROL_REFERENCES) {
    assert.ok(reference.tool, reference.id);
    assert.ok(reference.owner, reference.id);
    assert.ok(reference.command, reference.id);
    assert.ok(reference.report, reference.id);
    assert.ok(reference.mode, reference.id);
  }
  for (const required of ["codeql", "semgrep", "sonarqube", "playwright", "maestro", "k6", "vitest", "pytest", "stryker", "ruff", "pip-audit", "dependency-review", "gitnexus", "tlc", "postgresql-pgtap"]) {
    assert.ok(ids.includes(required), `missing specialized reference: ${required}`);
  }
});

test("every public producer resolves once in a profile or as an explicit dependency", () => {
  for (const scope of ["all", "web", "mobile", "node", "python", "sql"]) {
    const plan = planQualityAudit("all", { scope });
    const ids = plan.ordered.map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length, scope);
    for (const [id, producer] of Object.entries(QUALITY_CATALOG)) {
      assert.ok(ids.includes(id), `${scope}: unreachable ${id}`);
      const position = ids.indexOf(id);
      for (const dependency of producer.dependencies) assert.ok(ids.indexOf(dependency) < position, `${id}: ${dependency}`);
      assert.equal(plan.ordered[position].applicable, scope === "all" || producer.scopes.includes(scope), `${scope}: ${id}`);
    }
  }
});

test("direct CI quality checks resolve to a producer or an explicit exclusion", () => {
  for (const file of fs.readdirSync(path.join(root, ".github/workflows"))) {
    if (!/\.ya?ml$/.test(file)) continue;
    const workflow = read(`.github/workflows/${file}`);
    for (const [, owner] of workflow.matchAll(/\bnode\s+(scripts\/checks\/check-[\w-]+\.mjs)\b/g)) {
      assert.ok(fs.existsSync(path.join(root, owner)), `${file}: missing ${owner}`);
      assert.ok(classifyQualityOwner(owner), `${file}: unclassified ${owner}`);
    }
  }
  assert.equal(classifyQualityOwner("scripts/checks/check-cycles.mjs").kind, "quality");
  assert.equal(classifyQualityOwner("scripts/checks/check-coverage.mjs").kind, "excluded");
  assert.equal(classifyQualityOwner("scripts/checks/check-unknown.mjs"), null);
});

test("workspace lint respects native configurations, warnings and ignored files", async () => {
  const calls = [];
  const root = path.resolve("fixture");
  assert.equal(workspaceLintPath("scripts/a.ts"), null);
  const result = await runWorkspaceLint({ root,
    files: ["apps/web/src/a.ts", "apps/mobile/b.ts", "apps/mobile/ignored.ts"],
    eslintFactory: (options) => {
      calls.push(options);
      return {
        isPathIgnored: async (file) => file.endsWith("ignored.ts"),
        lintFiles: async (files) => files.map((file) => ({
          filePath: path.join(options.cwd, file),
          messages: [{ ruleId: "example", severity: 1, line: 2, message: "warning" }],
        })),
      };
    },
  });
  assert.equal(calls.length, 2);
  assert.ok(calls[1].overrideConfigFile.endsWith("eslint.config.mjs"));
  assert.equal(result.status, "FAIL");
  assert.equal(result.measurementStatus, "PARTIAL");
  assert.equal(result.findings.length, 2);
  assert.equal(result.excludedFiles[0].reason, "ESLINT_IGNORED");
});

test("CI quality commands resolve to the same producers as their npm aliases", () => {
  const scripts = JSON.parse(read("package.json")).scripts;
  for (const file of fs.readdirSync(path.join(root, ".github/workflows"))) {
    if (!/\.ya?ml$/.test(file)) continue;
    const workflow = read(`.github/workflows/${file}`);
    for (const [, name] of workflow.matchAll(/npm run ((?:quality:|check:)[\w:-]+)/g)) {
      assert.ok(scripts[name], `${file}: missing ${name}`);
      assert.ok(classifyQualityCommand(name, scripts[name]), `${file}: unclassified ${name}`);
    }
  }
});

test("native historical debt survives consolidation without changing policy verdicts", () => {
  const metric = { key: "complexity:a.ts:f", metric: "complexity", category: "métier/domain pur", path: "a.ts", functionIdentity: "f", value: 18 };
  const complexity = { status: "PASS", measurementStatus: "MEASURED", metrics: [metric, { ...metric, key: "other", value: 2 }],
    baseline: { entries: [metric] }, result: { failures: [], reviews: [], improvements: [], stale: [] } };
  const heavy = { status: "PASS", measurementStatus: "MEASURED", evaluation: {
    hardOffenders: [{ file: "a.ts", lines: 900 }], reviewWarnings: [{ file: "a.ts" }, { file: "b.ts" }],
    newReviewOffenders: [{ file: "b.ts" }],
  } };
  const results = new Map([["complexity", complexity], ["top-heavy", heavy]]);
  const consolidated = consolidateQualityResults(results, [...results.keys()]);
  assert.equal(consolidated.policyStatus, "PASS");
  assert.equal(consolidated.findings.length, 3);
  assert.equal(consolidated.findings.find((entry) => entry.sources.includes("complexity")).classification, "HISTORICAL_DEBT");
  assert.equal(producerFindings("top-heavy", heavy).filter((entry) => entry.file === "a.ts").length, 1);
});

test("derived reports expose native signals and retain their source", async () => {
  const execute = createQualityProducers({ root, auditedSha: "a".repeat(40), options: parseQualitySelectors([], "debt"), legacy: () => { throw new Error("Unexpected legacy call"); } });
  const results = new Map([
    ["hotspots", { files: [{ file: "a.ts", hotspotCandidate: true }, { file: "b.ts", hotspotCandidate: false }] }],
    ["testability", { domains: [{ domain: "auth", criticalEvidence: "NOT_MEASURED" }, { domain: "ui", criticalEvidence: "PRESENT" }] }],
    ["maintainability", { findings: [{ file: "c.ts", ruleId: "LOCAL" }] }],
  ]);
  const report = await execute("debt-prioritization", { results });
  assert.deepEqual(report.findings.map((entry) => entry.source), ["hotspots", "testability", "maintainability"]);
  assert.equal(report.findings[1].rule, "CRITICAL_TEST_EVIDENCE_MISSING");
  assert.equal(producerFindings("coverage-duplication", { files: [{ receptionVerdict: "FAIL" }, { receptionVerdict: "PASS" }] }).length, 1);
});

test("public facade producer executes the native check and reports its violations", async () => {
  const view = { exists: () => false, readText: () => "" };
  const violations = findPublicFacadeViolations(view);
  assert.ok(violations.length > 0);
  const execute = createQualityProducers({ root, auditedSha: "a".repeat(40), options: parseQualitySelectors([], "architecture"),
    repositoryViewFactory: () => view, legacy: () => { throw new Error("Unexpected legacy call"); } });
  const result = await execute("public-facades", { results: new Map() });
  assert.equal(result.status, "FAIL");
  assert.equal(result.findings.length, violations.length);
});

test("profile fixtures resolve every applicable producer once and consolidate native findings", async () => {
  for (const profile of QUALITY_PROFILES) {
    const plan = planQualityAudit(profile, { scope: "web" });
    const calls = new Set();
    const results = await executeQualityPlan(plan, async (id, context) => {
      assert.ok(!calls.has(id), `${profile}: repeated ${id}`);
      calls.add(id);
      for (const dependency of context.producer.dependencies) assert.ok(context.results.has(dependency));
      return { measurementStatus: "MEASURED", status: "PASS", findings: id === "public-facades" ? [{ file: "a.ts", rule: "FACADE" }] : [] };
    });
    assert.equal(calls.size, plan.ordered.filter((entry) => entry.applicable).length);
    const report = consolidateQualityResults(results, plan.requested);
    assert.equal(report.completeness, "COMPLETE", profile);
    if (plan.requested.includes("public-facades")) assert.ok(report.findings.some((entry) => entry.sources.includes("public-facades")));
  }
});
