import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import os from "node:os";
import path from "node:path";
import { inspectCandidateArtifactManifests, validateCandidateManifestFile } from "./candidate-artifacts.mjs";
import { createFilesystemRepositoryView } from "./repository-view.mjs";

function setup(artifactFile = "candidates/update.patch", targetPaths = ["AGENTS.md"], status = "CANDIDATE") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-candidate-artifacts-"));
  const dir = path.join(root, "documentation/specs/example"); fs.mkdirSync(path.join(dir, "candidates"), { recursive: true });
  const artifactPath = path.join(dir, "candidates/update.patch"); const content = "diff --git a/AGENTS.md b/AGENTS.md\n"; fs.writeFileSync(artifactPath, content);
  const manifest = { schemaVersion: 2, status, candidateId: "example", baseSha: "a".repeat(40), dependencies: [], artifacts: [{ file: artifactFile, targetPaths, kind: "patch", sha256: crypto.createHash("sha256").update(content).digest("hex"), sourceFingerprints: {} }] };
  const manifestPath = path.join(dir, "CANDIDATE.manifest.json"); fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  return { root, manifestPath, artifactPath, manifest };
}

test("accepts a present patch with exact target mapping and matching digest", () => { const x = setup(); try { assert.deepEqual(validateCandidateManifestFile(x.root, x.manifestPath), []); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
test("rejects a manifest-only candidate or missing published artifact", () => { const x = setup("candidates/missing.patch", ["AGENTS.md"], "PUBLISHED"); try { assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("artifact is absent"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
test("rejects traversal in artifact path and target mapping", () => { const x = setup("../escape.patch", ["../AGENTS.md"]); try { const errors = validateCandidateManifestFile(x.root, x.manifestPath); assert.ok(errors.some((error) => error.includes("safe path"))); assert.ok(errors.some((error) => error.includes("safe repository-relative"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
test("rejects stale candidate digests", () => { const x = setup(); x.manifest.artifacts[0].sha256 = "0".repeat(64); fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest)); try { assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("SHA-256 mismatch"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("rejects malformed JSON and exact patch target mismatches", () => { const x = setup(); try { fs.writeFileSync(x.manifestPath, "{"); assert.ok(validateCandidateManifestFile(x.root, x.manifestPath)[0].includes("invalid JSON")); fs.writeFileSync(x.manifestPath, JSON.stringify({ ...x.manifest, artifacts: [{ ...x.manifest.artifacts[0], targetPaths: ["wrong.ts"] }] })); assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("exactly match"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("reports source changes, informative overlaps, dependencies and legacy metadata", () => { const x = setup(); try {
  const secondDir = path.join(x.root, "documentation/specs/other"); fs.mkdirSync(secondDir, { recursive: true });
  const secondPatch = "diff --git a/AGENTS.md b/AGENTS.md\n"; fs.writeFileSync(path.join(secondDir, "update.patch"), secondPatch);
  fs.writeFileSync(path.join(secondDir, "CANDIDATE.manifest.json"), JSON.stringify({ ...x.manifest, candidateId: "other", dependencies: ["missing"], artifacts: [{ ...x.manifest.artifacts[0], file: "update.patch", sha256: crypto.createHash("sha256").update(secondPatch).digest("hex"), sourceFingerprints: { "AGENTS.md": "0".repeat(64) } }] }));
  fs.writeFileSync(path.join(secondDir, "MANIFEST.json"), "{ historical }");
  const result = inspectCandidateArtifactManifests(x.root);
  assert.ok(result.findings.some((finding) => finding.includes("undeclared dependency")));
  assert.ok(result.candidates.some((candidate) => candidate.status === "SOURCE_MODIFIED" || candidate.status === "POTENTIAL_COLLISION"));
  assert.ok(result.candidates.some((candidate) => candidate.status === "LEGACY_READ_ONLY"));
} finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("rejects symlinked candidate artifact paths", () => { const x = setup(); try { const actual = fs.readFileSync(x.artifactPath); fs.unlinkSync(x.artifactPath); const external = path.join(x.root, "outside.patch"); fs.writeFileSync(external, actual); fs.symlinkSync(external, x.artifactPath); assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("symlink"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("reports base evolution without making it a blocking integrity finding", () => { const x = setup(); try { const filesystem = createFilesystemRepositoryView(x.root); const view = Object.freeze({ ...filesystem, mode: "git", ref: "b".repeat(40) }); const result = inspectCandidateArtifactManifests(x.root, { view }); assert.deepEqual(result.findings, []); assert.equal(result.candidates.find((candidate) => candidate.candidateId === "example").status, "BASE_EVOLVED"); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
