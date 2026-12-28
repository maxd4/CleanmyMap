import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { diagnosticToAnomalies, generateRegistry, historicalCompatibilityCampaign, historicalCompatibilityFindings, mergeRegistry, renderReadme, transitionStatus, validateRegistry } from "./browser-anomaly-registry.mjs";
import { attachCompleteFailureSignatures, buildCompactPlaywrightDiagnostic } from "./playwright-compact-diagnostics.mjs";

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "browser-anomalies-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "--allow-empty", "-qm", "base"], { cwd: root });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const treeSha = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
  const diagnostic = (overrides = {}) => ({
    kind: "playwright-compact-diagnostic",
    execution: { attestable: true, candidateSha: sha, candidateTreeSha: treeSha, scope: "DYNAMIC_CANDIDATE", id: "run-1" },
    failures: [{ signatureId: "a".repeat(64), phase: "test", category: "assertion", code: "ASSERTION_FAILURE", scenario: "visual › family-home › desktop-chromium", file: "visual.spec.ts", expected: "visible", actual: "hidden", detail: "expected visible", ...overrides }],
  });
  return { root, sha, diagnostic };
}

test("deduplicates equivalent browser failures across environments and preserves unseen anomalies", () => {
  const first = { id: "BA-AAAAAAAAAAAA", status: "OPEN", priority: "P2", category: "test", proofs: [{ sha: "1".repeat(40), signatureId: "x" }], environments: [{ browser: "chromium" }] };
  const merged = mergeRegistry({ schemaVersion: 1, anomalies: [first] }, [{ ...structuredClone(first), proofs: [{ sha: "2".repeat(40), signatureId: "y" }], environments: [{ browser: "firefox" }] }]);
  assert.equal(merged.anomalies.length, 1);
  assert.deepEqual(merged.anomalies[0].proofs.map((proof) => proof.sha), ["1".repeat(40), "2".repeat(40)]);
  const absent = mergeRegistry(merged, []);
  assert.equal(absent.anomalies[0].status, "OPEN");
});

test("imports only diagnostics whose candidate commit and tree are attestable", (t) => {
  const { root, sha, diagnostic } = fixture(t);
  const records = diagnosticToAnomalies(diagnostic(), "artifacts/ci/playwright-diagnostics/proof.json", { repositoryRoot: root });
  assert.equal(records.length, 1);
  assert.equal(records[0].category, "test");
  assert.equal(records[0].status, "OPEN");
  assert.equal(records[0].proofs[0].sha, sha);
  assert.equal(records[0].environments[0].os, null);
  assert.equal(diagnosticToAnomalies({ ...diagnostic(), execution: { ...diagnostic().execution, attestable: false } }, "x", { repositoryRoot: root }).length, 0);
});

test("classifies confirmed axe WCAG 2.2 AA violations as accessibility anomalies", (t) => {
  const { root, diagnostic } = fixture(t);
  const [record] = diagnosticToAnomalies(diagnostic({
    code: "ASSERTION_FAILURE",
    detail: "AXE_WCAG22_AA_VIOLATION renderedState=public action form; rule=label; target=input[name=email]",
  }), "artifacts/ci/playwright-diagnostics/proof.json", { repositoryRoot: root });
  assert.equal(record.category, "accessibility");
  assert.equal(record.domain, "accessibility");
});

test("keeps distinct axe rule identities in compact signatures and merges exact reappearances", (t) => {
  const { root, diagnostic } = fixture(t);
  const axeFailure = (axeRules) => buildCompactPlaywrightDiagnostic({
    status: "failed",
    stats: { expected: 1, unexpected: 1, skipped: 0, flaky: 0 },
    suites: [{ title: "pilot", file: "e2e/pilot.spec.ts", specs: [{
      title: "public form", file: "e2e/pilot.spec.ts", line: 42,
      tests: [{ projectName: "chromium", status: "unexpected", results: [{
        status: "failed", phase: "test", errors: [{ code: "AXE_WCAG22_AA_VIOLATION", message: `AXE_WCAG22_AA_VIOLATION renderedState=public form axeRules=${axeRules}` }],
      }] }],
    }] }],
  }).diagnostic.failures[0];
  const label = axeFailure("label");
  const contrast = axeFailure("color-contrast");
  const orderedPair = axeFailure("color-contrast,label");
  // accessibility-axe sorts IDs before building the first-line assertion text.
  const reversedPair = axeFailure([..."label,color-contrast".split(",")].sort().join(","));

  assert.notEqual(label.signatureId, contrast.signatureId);
  assert.notEqual(label.signatureId, orderedPair.signatureId);
  assert.equal(orderedPair.signatureId, reversedPair.signatureId);
  assert.match(orderedPair.detail, /axeRules=color-contrast,label/);

  const first = diagnosticToAnomalies(diagnostic({ ...orderedPair, category: "accessibility", code: "AXE_WCAG22_AA_VIOLATION" }), "axe.json", { repositoryRoot: root });
  const repeatedDiagnostic = diagnostic({ ...reversedPair, category: "accessibility", code: "AXE_WCAG22_AA_VIOLATION" });
  repeatedDiagnostic.execution.id = "run-2";
  const repeated = diagnosticToAnomalies(repeatedDiagnostic, "axe.json", { repositoryRoot: root });
  const merged = mergeRegistry({ schemaVersion: 1, anomalies: first }, repeated);
  assert.equal(merged.anomalies.length, 1);
  assert.equal(merged.anomalies[0].proofs.length, 2);
  assert.equal(merged.anomalies[0].category, "accessibility");
});

test("classifies runner failures as infrastructure blockers without calling them product defects", (t) => {
  const { root, diagnostic } = fixture(t);
  const [record] = diagnosticToAnomalies(diagnostic({ phase: "runner", category: "infrastructure", scenario: "Playwright runner", file: "unknown" }), "compact.json", { repositoryRoot: root });
  assert.equal(record.category, "infrastructure");
  assert.equal(record.status, "BLOCKED");
  assert.deepEqual(record.runtimeFiles, []);
});

test("imports the historical 28-case compatibility campaign as deduplicated, causally qualified groups", () => {
  const findings = historicalCompatibilityFindings();
  const campaign = historicalCompatibilityCampaign()[0];
  assert.equal(findings.length, 5);
  assert.ok(findings.some((finding) => finding.category === "runtime"));
  assert.ok(findings.some((finding) => finding.category === "test"));
  assert.ok(findings.some((finding) => finding.category === "infrastructure"));
  assert.ok(findings.every((finding) => finding.diagnosis.kind === "HYPOTHESIS"));
  assert.equal(campaign.failuresByBrowser.chromium + campaign.failuresByBrowser.firefox + campaign.failuresByBrowser.webkit, 28);
  const merged = mergeRegistry({ schemaVersion: 1, anomalies: findings, campaigns: [campaign] }, findings);
  assert.equal(merged.anomalies.length, 5);
  assert.equal(merged.campaigns.length, 1);
  assert.match(renderReadme(merged), /28 FAIL/);
  assert.match(renderReadme(merged), /documentation\/specs\/cross-platform-compatibility\/README_CODEX\.md/);
});

test("requires a corrected behavioral proof for VERIFIED and enforces status transitions", (t) => {
  const { root, sha } = fixture(t);
  const treeSha = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
  const reference = "artifacts/ci/playwright-diagnostics/proof.json";
  mkdirSync(path.dirname(path.join(root, reference)), { recursive: true });
  writeFileSync(path.join(root, reference), JSON.stringify({
    schemaVersion: 1, kind: "playwright-behavioral-proof",
    execution: { candidateSha: sha, candidateTreeSha: treeSha, id: "run-1", completedAt: "2026-12-02T12:00:00.000Z", attestable: true },
    passedScenarios: ["pilot › corrected scenario › chromium"],
  }));
  const registry = { schemaVersion: 1, anomalies: [{ id: "BA-AAAAAAAAAAAA", status: "FIXED", priority: "P2", category: "test", proofs: [
    { sha, scenario: "pilot › corrected scenario › chromium", signatureId: "recorded-failure", observedAt: "2026-12-02T11:00:00.000Z" },
    { sha, scenario: "pilot › other scenario › chromium", signatureId: "other-recorded-failure", observedAt: "2026-12-02T11:00:00.000Z" },
  ], environments: [] }] };
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha, scenario: "x", reference, corrected: true, behavioral: true }, { repositoryRoot: root }), /recorded failure scenario/);
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha, scenario: "pilot › other scenario › chromium", reference, corrected: true, behavioral: true }, { repositoryRoot: root }), /exact passing scenario/);
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha: "1".repeat(40), scenario: "pilot › corrected scenario › chromium", reference, corrected: true, behavioral: true }, { repositoryRoot: root }), /does not match/);
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha, scenario: "pilot › corrected scenario › chromium", reference: "artifacts/missing.json", corrected: true, behavioral: true }, { repositoryRoot: root }), /missing or invalid/);
  transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha, scenario: "pilot › corrected scenario › chromium", reference, corrected: true, behavioral: true }, { repositoryRoot: root });
  assert.equal(validateRegistry(registry), true);
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "BLOCKED"), /Invalid status transition/);
});

test("reopens verified anomalies only when a new candidate failure proof appears", () => {
  const failure = { sha: "1".repeat(40), signatureId: "same-signature", executionId: "run-old", scenario: "scenario", observedAt: "2026-12-02T10:00:00.000Z" };
  const correction = { sha: "1".repeat(40), signatureId: null, scenario: "scenario", reference: "artifacts/proof.json", behavioral: true, corrected: true };
  const prior = { id: "BA-AAAAAAAAAAAA", status: "VERIFIED", priority: "P2", category: "test", proofs: [failure, correction], environments: [] };
  const reimport = mergeRegistry({ schemaVersion: 1, anomalies: [prior] }, [{ ...structuredClone(prior), status: "OPEN", proofs: [failure] }]);
  assert.equal(reimport.anomalies[0].status, "VERIFIED");
  const regression = mergeRegistry({ schemaVersion: 1, anomalies: [prior] }, [{ ...structuredClone(prior), status: "OPEN", proofs: [{ ...failure, executionId: "run-new", observedAt: "2026-12-02T12:00:00.000Z" }] }]);
  assert.equal(regression.anomalies[0].status, "INVESTIGATING");
  assert.equal(regression.anomalies[0].proofs.length, 3);
});

test("rejects behavioral proof completed before the latest failure for that scenario", (t) => {
  const { root, sha } = fixture(t);
  const treeSha = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
  const reference = "artifacts/ci/playwright-diagnostics/proof.json";
  const filename = path.join(root, reference);
  mkdirSync(path.dirname(filename), { recursive: true });
  const scenario = "pilot › corrected scenario › chromium";
  const registry = { schemaVersion: 1, anomalies: [{ id: "BA-AAAAAAAAAAAA", status: "FIXED", priority: "P2", category: "test", proofs: [
    { sha, scenario, signatureId: "latest-failure", observedAt: "2026-12-02T12:00:00.000Z" },
  ], environments: [] }] };
  const writeProof = (completedAt) => writeFileSync(filename, JSON.stringify({
    schemaVersion: 1, kind: "playwright-behavioral-proof",
    execution: { candidateSha: sha, candidateTreeSha: treeSha, id: "run-proof", completedAt, attestable: true },
    passedScenarios: [scenario],
  }));
  writeProof("2026-12-02T11:59:59.000Z");
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha, scenario, reference }, { repositoryRoot: root }), /predates the latest recorded failure/);
  writeProof("2026-12-02T12:00:01.000Z");
  transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha, scenario, reference }, { repositoryRoot: root });
  assert.equal(registry.anomalies[0].status, "VERIFIED");
});

test("renders the exact reference for unbound measurement evidence", () => {
  const registry = { schemaVersion: 1, anomalies: [{
    id: "BA-AAAAAAAAAAAA", status: "OPEN", priority: "P2", category: "accessibility",
    page: "Admin", feature: "mesure de contraste", domain: "accessibility", component: "visual-regression-primitives.spec.ts",
    environments: [{ browser: "chromium" }], expected: "Mesurer le contraste du texte visible.", observed: "MEASUREMENT_UNAVAILABLE; la conformité AA n'est pas établie.",
    diagnosis: { kind: "HYPOTHESIS", cause: null, hypothesis: "Le masque de glyphes n'a pas été détecté; l'occultation n'est pas démontrée." },
    proofs: [{ sha: "UNBOUND_WORKTREE", scenario: "Admin contraste", reference: "UNBOUND_WORKTREE · run local · /admin" }],
    proposedFix: "Fiabiliser la mesure et réévaluer le texte visible.",
  }] };
  assert.match(renderReadme(registry), /UNBOUND_WORKTREE · run local · \/admin/);
});

test("generation persists old records, emits a generated README, and sanitizes private data", (t) => {
  const { root, sha, diagnostic } = fixture(t);
  const diagDir = path.join(root, "artifacts/ci/playwright-diagnostics", sha);
  mkdirSync(diagDir, { recursive: true });
  const syntheticPrivateValues = ["cookie", ": ", "synthetic_value", " ", "person", "@", "example.invalid", " ", "https://example.test/a", "?token", "=", "fake"].join("");
  writeFileSync(path.join(diagDir, "run.json"), JSON.stringify(diagnostic({ detail: syntheticPrivateValues })));
  const registryPath = path.join(root, "documentation/operations/audits/browser-anomalies/anomalies.json");
  const readmePath = path.join(root, "documentation/operations/audits/browser-anomalies/README.md");
  const first = generateRegistry({ repositoryRoot: root, registryPath, readmePath });
  assert.equal(first.anomalies.length, 1);
  const second = generateRegistry({ repositoryRoot: root, registryPath, readmePath, diagnosticsDirectory: path.join(root, "missing-diagnostics") });
  assert.equal(second.anomalies.length, 1);
  const json = readFileSync(registryPath, "utf8");
  assert.doesNotMatch(json, /synthetic_value|person@example\.invalid|\?token=fake/);
  assert.match(readFileSync(readmePath, "utf8"), /BA-[A-F0-9]{12}/);
  assert.equal(renderReadme(second).includes("HYPOTHESIS"), false);
  assert.match(json, new RegExp(`artifacts/ci/playwright-diagnostics/${sha}/run\\.json`));
  assert.match(json, /hypothesis/);
});

test("registers every full signature before the compact diagnostic truncates its failure list", (t) => {
  const { root, sha } = fixture(t);
  const treeSha = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
  const errors = Array.from({ length: 18 }, (_, index) => ({
    title: `scenario ${index}`, projectName: "chromium", status: "unexpected",
    results: [{ status: "failed", errors: [{ message: `Expected: visible-${index}\nReceived: hidden-${index}`, expected: `visible-${index}`, actual: `hidden-${index}` }] }],
  }));
  const suiteReport = { status: "failed", suites: [{ title: "pilot", file: "visual.spec.ts", specs: errors.map((item) => ({ title: item.title, file: "visual.spec.ts", tests: [item] })) }] };
  const result = buildCompactPlaywrightDiagnostic(suiteReport, {
    maxBytes: 1200,
    candidateIdentity: { attestable: true, sha, treeSha, scope: "DYNAMIC_CANDIDATE" },
    executionId: "many-failures",
  });
  assert.equal(result.investigationFailures.length, 18);
  assert.ok(result.diagnostic.omittedSignatures > 0);
  const fullDiagnostic = attachCompleteFailureSignatures(result.diagnostic, result.investigationFailures);
  const registry = generateRegistry({
    repositoryRoot: root,
    diagnosticsDirectory: path.join(root, "no-diagnostics"),
    registryPath: path.join(root, "documentation/anomalies.json"),
    readmePath: path.join(root, "documentation/README.md"),
    incomingDiagnostics: [{ diagnostic: fullDiagnostic, reference: "artifacts/ci/playwright-diagnostics/proof.json" }],
  });
  assert.equal(registry.anomalies.length, 18);
});

test("serializes concurrent registry generations without losing either update", async (t) => {
  const { root, sha, diagnostic } = fixture(t);
  const registryPath = path.join(root, "documentation/anomalies.json");
  const readmePath = path.join(root, "documentation/README.md");
  const dirs = ["first", "second"].map((name) => path.join(root, "artifacts/ci", name));
  dirs.forEach((dir, index) => {
    mkdirSync(path.join(dir, sha), { recursive: true });
    const item = diagnostic({ scenario: `visual › failure-${index}`, signatureId: String(index + 1).repeat(64) });
    writeFileSync(path.join(dir, sha, "run.json"), JSON.stringify(item));
  });
  const moduleUrl = pathToFileURL(path.resolve("scripts/ci/browser-anomaly-registry.mjs")).href;
  const run = (directory) => new Promise((resolve, reject) => {
    const source = `import { generateRegistry } from ${JSON.stringify(moduleUrl)}; generateRegistry({ repositoryRoot: ${JSON.stringify(root)}, diagnosticsDirectory: ${JSON.stringify(directory)}, registryPath: ${JSON.stringify(registryPath)}, readmePath: ${JSON.stringify(readmePath)} });`;
    const child = spawn(process.execPath, ["--input-type=module", "-e", source], { cwd: root, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8"); child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(stderr || `registry child exited ${code}`)));
  });
  await Promise.all(dirs.map(run));
  const registry = JSON.parse(readFileSync(registryPath, "utf8"));
  assert.equal(registry.anomalies.length, 2);
  assert.deepEqual(registry.anomalies.map((item) => item.lastSeenSha), [sha, sha]);
});
