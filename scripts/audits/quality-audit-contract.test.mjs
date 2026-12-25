import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { executeQualityPlan, planQualityAudit, QUALITY_PROFILES } from "./quality-audit-catalog.mjs";
import { consolidateQualityResults } from "./quality-audit-producers.mjs";
import { captureRepositorySnapshot, qualityAuditExitCode, runQualityAudit, runQualityProfile } from "./run-quality-audit.mjs";
import { parseQualitySelectors } from "./quality-audit-producers.mjs";
import { buildUiDensityReport } from "./ui-density.mjs";

test("each profile propagates missing, stale, partial and failed producer evidence", async () => {
  for (const profile of QUALITY_PROFILES) {
    const plan = planQualityAudit(profile);
    const run = (fault, outcome) => executeQualityPlan(plan, async (id) => {
      if (id === fault) {
        if (outcome === "THROW") throw new Error(`engine failed: ${id}`);
        return { status: "PASS", measurementStatus: outcome };
      }
      return { status: "PASS", measurementStatus: "MEASURED" };
    });
    const baseline = consolidateQualityResults(await run(), plan.requested);
    assert.equal(baseline.completeness, "COMPLETE", profile);
    assert.equal(baseline.policyStatus, "PASS", profile);
    for (const producer of plan.ordered) {
      for (const outcome of ["NOT_MEASURED", "STALE", "PARTIAL", "THROW"]) {
        const results = await run(producer.id, outcome);
        const report = consolidateQualityResults(results, plan.requested);
        const label = `${profile}/${producer.id}/${outcome}`;
        assert.equal(report.completeness, "PARTIAL", label);
        assert.notEqual(report.policyStatus, "PASS", label);
        assert.equal(report.executionStatus, outcome === "THROW" ? "FAIL" : "PASS", label);
      }
    }
  }
});

test("policy failure is measured, while exclusions require a reason and dependencies remain explicit", async () => {
  const plan = planQualityAudit("ui");
  const results = await executeQualityPlan(plan, async (id) => id === "complexity"
    ? { status: "FAIL", measurementStatus: "MEASURED" }
    : { status: "PASS", measurementStatus: "MEASURED" });
  const failedPolicy = consolidateQualityResults(results, plan.requested);
  assert.equal(failedPolicy.completeness, "COMPLETE");
  assert.equal(failedPolicy.executionStatus, "PASS");
  assert.equal(failedPolicy.policyStatus, "FAIL");
  const excluded = await executeQualityPlan(plan, async (id) => id === "complexity"
    ? { measurementStatus: "EXCLUDED_JUSTIFIED", reason: "NO_APPLICABLE_SOURCE_FILES" }
    : { status: "PASS", measurementStatus: "MEASURED" });
  assert.equal(excluded.get("maintainability").measurementStatus, "MEASURED");
  const unexplained = await executeQualityPlan(plan, async () => ({ measurementStatus: "EXCLUDED_JUSTIFIED" }));
  assert.equal(consolidateQualityResults(unexplained, plan.requested).completeness, "PARTIAL");
});

test("a real UI finding survives the persisted profile report and exit policy", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-contract-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const file = "apps/web/src/Widget.tsx";
  fs.mkdirSync(path.join(root, "apps/web/src"), { recursive: true });
  fs.writeFileSync(path.join(root, file), `export function Widget() { return <main><p>${"Long explanation. ".repeat(100)}</p><button>Continue</button></main>; }\n`);
  git("init");
  git("add", file);
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture");
  const sha = git("rev-parse", "HEAD");
  const snapshot = () => captureRepositorySnapshot({ root });
  const engine = async (id) => {
    assert.equal(id, "complexity");
    return { status: "PASS", measurementStatus: "MEASURED", result: { failures: [], reviews: [], improvements: [], stale: [] } };
  };
  const result = await runQualityProfile("ui", { root, snapshot, engine, runId: "fixture", options: parseQualitySelectors([`--files=${file}`], "ui") });
  const report = JSON.parse(fs.readFileSync(result.paths.report, "utf8"));
  const manifest = JSON.parse(fs.readFileSync(result.paths.manifest, "utf8"));
  assert.equal(manifest.auditedHead, sha);
  assert.equal(report.completeness, "COMPLETE");
  assert.ok(report.findings.some((entry) => entry.file === file && entry.sources.includes("ui-density") && entry.finding.code === "VERY_LONG_PARAGRAPH"));
  assert.equal(qualityAuditExitCode(result, { strict: true }), 0);
  let snapshots = 0;
  const moved = await runQualityProfile("ui", { root, engine, persist: false,
    candidate: { sha, tree: null, worktree: "CLEAN" },
    snapshot: () => ({ auditedHead: snapshots++ ? "b".repeat(40) : sha }),
    options: parseQualitySelectors([`--files=${file}`], "ui") });
  assert.equal(moved.completeness, "PARTIAL");
  assert.ok(moved.contract.limits.includes("CANDIDATE_CHANGED_DURING_AUDIT"));
  assert.equal(qualityAuditExitCode({ orchestration: moved }, { strict: true }), 1);
  const incomplete = { status: "NOT_MEASURED", orchestration: { completeness: "PARTIAL" } };
  assert.equal(qualityAuditExitCode(incomplete), 0);
  assert.equal(qualityAuditExitCode(incomplete, { strict: true }), 1);
  assert.equal(qualityAuditExitCode({ ...incomplete, status: "FAIL" }), 1);
  assert.equal(qualityAuditExitCode({ ...incomplete, projectionStatus: "FAIL" }), 1);
  const testing = await runQualityProfile("testing", { root, snapshot, runId: "testing", options: parseQualitySelectors([`--files=${file}`], "testing") });
  const testingReport = JSON.parse(fs.readFileSync(testing.paths.report, "utf8"));
  assert.equal(testingReport.completeness, "PARTIAL");
  assert.equal(testingReport.policyStatus, "NOT_MEASURED");
  for (const id of ["coverage", "duplication", "module-test-metrics", "mutation"]) {
    assert.ok(["NOT_MEASURED", "PARTIAL", "STALE"].includes(testingReport.producers.find((entry) => entry.id === id).measurementStatus), id);
  }
  assert.equal(qualityAuditExitCode(testing, { strict: true }), 1);
});

test("classifies the SPOGOMI registration quiz as pedagogical without lowering density thresholds", () => {
  const file = "apps/web/src/components/spogomi/spogomi-registration-quiz.tsx";
  const copy = "Le règlement publié explique les consignes nécessaires avant les questions. ".repeat(8);
  const report = buildUiDensityReport({
    root: process.cwd(),
    auditedSha: "a".repeat(40),
    scope: "web",
    selectedFiles: [file],
    repositoryViewFactory: () => ({ listFiles: () => [file], readText: () => `export function SpogomiRegistrationQuiz(){ return <main><h1>Quiz</h1><p>${copy}</p><p>${copy}</p><button>Vérifier</button></main>; }` }),
  });
  const component = report.files[0].components[0];
  assert.equal(component.surface, "pedagogical");
  assert.ok(component.metrics.secondaryCharacters >= 300);
  assert.equal(component.signals.some((signal) => signal.code === "SECONDARY_TEXT_DENSITY"), false);
});

test("recognizes provider API product names in options while preserving real internal-term findings", () => {
  const file = "apps/web/src/components/reports/personal-ai-usage-coverage-panel.tsx";
  const buildReport = (copy) => buildUiDensityReport({
    root: process.cwd(),
    auditedSha: "b".repeat(40),
    scope: "web",
    selectedFiles: [file],
    repositoryViewFactory: () => ({ listFiles: () => [file], readText: () => `export function PersonalAiUsageCoveragePanel(){ return <main><h1>Fournisseur</h1><label>Fournisseur / produit<select><option>Anthropic API</option><option>Google API</option><option>Mistral API</option></select></label>${copy}</main>; }` }),
  });
  const productNames = buildReport("").files[0].components[0];
  assert.equal(productNames.signals.some((signal) => signal.code === "INTERNAL_TERM_VISIBLE"), false);
  const technicalCopy = buildReport("<p>API interne réservée aux administrateurs.</p>").files[0].components[0];
  assert.equal(technicalCopy.signals.filter((signal) => signal.code === "INTERNAL_TERM_VISIBLE").length, 1);
});

test("counts definition-list values as structured without masking dense prose", () => {
  const file = "apps/web/src/components/spogomi/spogomi-day-readiness-checklist.tsx";
  const value = "État opérationnel renseigné par l’organisateur pour préparer la division. ".repeat(2);
  const buildReport = (content) => buildUiDensityReport({
    root: process.cwd(),
    auditedSha: "c".repeat(40),
    scope: "web",
    selectedFiles: [file],
    repositoryViewFactory: () => ({ listFiles: () => [file], readText: () => `export function SpogomiDayReadinessChecklist(){ return <main><h1>Préparation</h1>${content}<button>Continuer</button></main>; }` }),
  });
  const structured = buildReport(`<dl><div><dt>Règlement</dt><dd>${value}</dd></div><div><dt>Catégories</dt><dd>${value}</dd></div><div><dt>Équipes</dt><dd>${value}</dd></div></dl>`).files[0].components[0];
  assert.equal(structured.metrics.secondaryCharacters, 0);
  assert.equal(structured.signals.some((signal) => signal.code === "SECONDARY_TEXT_DENSITY"), false);
  const prose = buildReport(`<p>${value}</p><p>${value}</p><p>${value}</p>`).files[0].components[0];
  assert.ok(prose.metrics.secondaryCharacters >= 300);
  assert.equal(prose.signals.some((signal) => signal.code === "SECONDARY_TEXT_DENSITY"), true);
});

test("legacy manifests never classify missing or partial measurements as measured", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-manifest-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [measurementStatus, expected] of [["NOT_MEASURED", "NOT_MEASURED"], ["STALE", "NOT_MEASURED"], ["PARTIAL", "PARTIAL"]]) {
    const result = await runQualityAudit("ui-density", {
      root, runId: measurementStatus, snapshot: () => ({ auditedHead: "a".repeat(40) }),
      engine: async () => ({ status: "PASS", measurementStatus }),
    });
    assert.equal(result.results[0].manifest.resultClass, expected);
  }
});
