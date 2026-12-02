import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { diagnosticToAnomalies, generateRegistry, historicalCompatibilityCampaign, historicalCompatibilityFindings, mergeRegistry, renderReadme, transitionStatus, validateRegistry } from "./browser-anomaly-registry.mjs";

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
  assert.match(renderReadme(merged), /README_CODEX\.md/);
});

test("requires a corrected behavioral proof for VERIFIED and enforces status transitions", () => {
  const registry = { schemaVersion: 1, anomalies: [{ id: "BA-AAAAAAAAAAAA", status: "FIXED", priority: "P2", category: "test", proofs: [], environments: [] }] };
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha: "1".repeat(40), scenario: "x", reference: "proof" }), /behavioral proof/);
  transitionStatus(registry, "BA-AAAAAAAAAAAA", "VERIFIED", { sha: "1".repeat(40), scenario: "x", reference: "proof", corrected: true, behavioral: true });
  assert.equal(validateRegistry(registry), true);
  assert.throws(() => transitionStatus(registry, "BA-AAAAAAAAAAAA", "BLOCKED"), /Invalid status transition/);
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
  assert.match(json, /\*\.json#signatureId=/);
  assert.match(json, /hypothesis/);
});
