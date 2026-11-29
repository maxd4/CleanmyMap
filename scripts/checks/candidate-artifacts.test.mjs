import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { test } from "node:test";
import os from "node:os";
import path from "node:path";
import { inspectCandidateArtifactManifests, validateCandidateManifestFile } from "./candidate-artifacts.mjs";
import { createFilesystemRepositoryView } from "./repository-view.mjs";
import { createGitRepositoryView } from "./repository-view.mjs";

function git(root, args, options = {}) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", ...options }).trim();
}

function setup(artifactFile = "candidates/update.patch", targetPaths = ["AGENTS.md"], status = "CANDIDATE") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-candidate-artifacts-"));
  git(root, ["init"]); git(root, ["config", "core.autocrlf", "false"]); git(root, ["config", "user.email", "candidate-test@example.invalid"]); git(root, ["config", "user.name", "Candidate Test"]);
  fs.writeFileSync(path.join(root, "AGENTS.md"), "source baseline\n"); git(root, ["add", "AGENTS.md"]); git(root, ["commit", "-m", "base"]);
  const baseSha = git(root, ["rev-parse", "HEAD"]);
  const dir = path.join(root, "documentation/specs/example"); fs.mkdirSync(path.join(dir, "candidates"), { recursive: true });
  const artifactPath = path.join(dir, "candidates/update.patch"); const content = "diff --git a/AGENTS.md b/AGENTS.md\n"; fs.writeFileSync(artifactPath, content);
  const manifest = { schemaVersion: 2, status, candidateId: "example", baseSha, dependencies: [], artifacts: [{ file: artifactFile, targetPaths, kind: "patch", sha256: crypto.createHash("sha256").update(content).digest("hex"), sourceFingerprints: {} }] };
  const manifestPath = path.join(dir, "CANDIDATE.manifest.json"); fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  return { root, manifestPath, artifactPath, manifest, baseSha };
}

function sha256(value) { return crypto.createHash("sha256").update(value).digest("hex"); }
function commitSnapshot(root, message) {
  git(root, ["add", "-A"]);
  git(root, ["commit", "-m", message]);
  return createGitRepositoryView(git(root, ["rev-parse", "HEAD"]), root);
}

test("accepts a present patch with exact target mapping and matching digest", () => { const x = setup(); try { assert.deepEqual(validateCandidateManifestFile(x.root, x.manifestPath), []); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
test("rejects a manifest-only candidate or missing published artifact", () => { const x = setup("candidates/missing.patch", ["AGENTS.md"], "PUBLISHED"); try { assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("artifact is absent"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
test("rejects traversal in artifact path and target mapping", () => { const x = setup("../escape.patch", ["../AGENTS.md"]); try { const errors = validateCandidateManifestFile(x.root, x.manifestPath); assert.ok(errors.some((error) => error.includes("safe path"))); assert.ok(errors.some((error) => error.includes("safe repository-relative"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });
test("rejects stale candidate digests", () => { const x = setup(); x.manifest.artifacts[0].sha256 = "0".repeat(64); fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest)); try { assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("SHA-256 mismatch"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("rejects malformed JSON and exact patch target mismatches", () => { const x = setup(); try { fs.writeFileSync(x.manifestPath, "{"); assert.ok(validateCandidateManifestFile(x.root, x.manifestPath)[0].includes("invalid JSON")); fs.writeFileSync(x.manifestPath, JSON.stringify({ ...x.manifest, artifacts: [{ ...x.manifest.artifacts[0], targetPaths: ["wrong.ts"] }] })); assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("exactly match"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("reports source changes, informative overlaps, dependencies and legacy metadata", () => { const x = setup(); try {
  const secondDir = path.join(x.root, "documentation/specs/other"); fs.mkdirSync(secondDir, { recursive: true });
  const secondPatch = "diff --git a/AGENTS.md b/AGENTS.md\n"; fs.writeFileSync(path.join(secondDir, "update.patch"), secondPatch);
  fs.writeFileSync(path.join(secondDir, "CANDIDATE.manifest.json"), JSON.stringify({ ...x.manifest, candidateId: "other", dependencies: ["missing"], artifacts: [{ ...x.manifest.artifacts[0], file: "update.patch", sha256: sha256(secondPatch), sourceFingerprints: { "AGENTS.md": sha256("source baseline\n") } }] }));
  fs.writeFileSync(path.join(x.root, "AGENTS.md"), "changed source\n");
  fs.writeFileSync(path.join(secondDir, "MANIFEST.json"), "{ historical }");
  const result = inspectCandidateArtifactManifests(x.root);
  assert.ok(result.findings.some((finding) => finding.includes("undeclared dependency")));
  assert.ok(result.candidates.some((candidate) => candidate.status === "SOURCE_MODIFIED" || candidate.status === "POTENTIAL_COLLISION"));
  assert.ok(result.candidates.some((candidate) => candidate.status === "LEGACY_READ_ONLY"));
} finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("rejects symlinked candidate artifact paths", () => { const x = setup(); try { const actual = fs.readFileSync(x.artifactPath); fs.unlinkSync(x.artifactPath); const external = path.join(x.root, "outside.patch"); fs.writeFileSync(external, actual); fs.symlinkSync(external, x.artifactPath); assert.ok(validateCandidateManifestFile(x.root, x.manifestPath).some((error) => error.includes("symlink"))); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("reports base evolution without making it a blocking integrity finding", () => { const x = setup(); try { const filesystem = createFilesystemRepositoryView(x.root); const view = Object.freeze({ ...filesystem, mode: "git", ref: "b".repeat(40) }); const result = inspectCandidateArtifactManifests(x.root, { view }); assert.deepEqual(result.findings, []); assert.equal(result.candidates.find((candidate) => candidate.candidateId === "example").status, "BASE_EVOLVED"); } finally { fs.rmSync(x.root, { recursive: true, force: true }); } });

test("valid JSON with null or invalid artifacts returns blocking diagnostics without throwing", () => {
  const x = setup();
  try {
    const invalidManifests = [null, { ...x.manifest, artifacts: {} }, { ...x.manifest, artifacts: [null] }];
    for (const manifest of invalidManifests) {
      fs.writeFileSync(x.manifestPath, JSON.stringify(manifest));
      const result = inspectCandidateArtifactManifests(x.root);
      assert.ok(result.findings.length > 0);
      assert.equal(result.candidates.find((candidate) => candidate.file.endsWith("CANDIDATE.manifest.json")).status, "INTEGRITY_INVALID");
    }
    x.manifest.baseSha = "f".repeat(40);
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    const missingBase = inspectCandidateArtifactManifests(x.root);
    assert.ok(missingBase.findings.some((finding) => finding.includes("baseSha does not resolve")));
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});

test("rejects non-string SHA and Git SHA values with blocking diagnostics", () => {
  const x = setup();
  try {
    const artifact = x.manifest.artifacts[0];
    const cases = [
      {
        mutate: () => { artifact.sha256 = [artifact.sha256]; },
        message: "SHA-256 mismatch",
      },
      {
        mutate: () => { x.manifest.baseSha = [x.baseSha]; },
        message: "baseSha must be a full Git SHA",
      },
      {
        mutate: () => { artifact.sourceFingerprints = { "AGENTS.md": [sha256("source baseline\n")] }; },
        message: "invalid source fingerprint",
      },
      {
        mutate: () => { artifact.targetFingerprints = { "AGENTS.md": [sha256("source baseline\n")] }; },
        message: "invalid target fingerprint",
      },
    ];

    for (const { mutate, message } of cases) {
      x.manifest.baseSha = x.baseSha;
      artifact.sha256 = sha256(fs.readFileSync(x.artifactPath));
      artifact.sourceFingerprints = {};
      delete artifact.targetFingerprints;
      mutate();
      fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
      let result;
      assert.doesNotThrow(() => { result = inspectCandidateArtifactManifests(x.root); });
      assert.ok(result.findings.some((finding) => finding.includes(message)), message);
    }
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});

test("null fingerprint means the path is absent, not a directory", () => {
  const x = setup();
  try {
    const nestedPath = path.join(x.root, "nested");
    fs.mkdirSync(nestedPath);
    fs.writeFileSync(path.join(nestedPath, "entry.txt"), "directory exists\n");
    git(x.root, ["add", "nested"]);
    git(x.root, ["commit", "-m", "add directory source"]);
    x.manifest.baseSha = git(x.root, ["rev-parse", "HEAD"]);
    const patch = "diff --git a/nested b/nested\n";
    fs.writeFileSync(x.artifactPath, patch);
    x.manifest.artifacts[0] = {
      ...x.manifest.artifacts[0],
      targetPaths: ["nested"],
      sha256: sha256(patch),
      sourceFingerprints: { nested: null },
    };
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    const errors = validateCandidateManifestFile(x.root, x.manifestPath);
    assert.ok(errors.some((error) => error.includes("source fingerprint does not match baseSha for nested")));
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});

test("integrity invalid remains the primary diagnostic when sources and targets also overlap", () => {
  const x = setup("candidates/missing.patch");
  try {
    x.manifest.artifacts[0].targetPaths = ["AGENTS.md"];
    x.manifest.artifacts[0].sourceFingerprints = { "AGENTS.md": "0".repeat(64) };
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    const otherDir = path.join(x.root, "documentation/specs/other"); fs.mkdirSync(otherDir, { recursive: true });
    const content = "diff --git a/AGENTS.md b/AGENTS.md\n"; fs.writeFileSync(path.join(otherDir, "update.patch"), content);
    fs.writeFileSync(path.join(otherDir, "CANDIDATE.manifest.json"), JSON.stringify({ ...x.manifest, candidateId: "other", artifacts: [{ ...x.manifest.artifacts[0], file: "update.patch", sha256: sha256(content), sourceFingerprints: { "AGENTS.md": sha256("source baseline\n") } }] }));
    const result = inspectCandidateArtifactManifests(x.root);
    assert.equal(result.candidates.find((candidate) => candidate.candidateId === "example").status, "INTEGRITY_INVALID");
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});

test("candidate consumption requires matching fingerprints for every target, including absent outputs", () => {
  const x = setup();
  try {
    const content = "diff --git a/AGENTS.md b/AGENTS.md\ndiff --git a/new.md b/new.md\n";
    fs.writeFileSync(x.artifactPath, content);
    x.manifest.artifacts[0] = { ...x.manifest.artifacts[0], targetPaths: ["AGENTS.md", "new.md"], sha256: sha256(content), targetFingerprints: { "AGENTS.md": sha256("source baseline\n") } };
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    let view = commitSnapshot(x.root, "candidate without full target fingerprints");
    let result = inspectCandidateArtifactManifests(x.root, { view });
    assert.notEqual(result.candidates.find((candidate) => candidate.candidateId === "example").status, "POTENTIALLY_CONSUMED");
    x.manifest.artifacts[0].targetFingerprints["new.md"] = null;
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    view = commitSnapshot(x.root, "candidate with complete target fingerprints");
    result = inspectCandidateArtifactManifests(x.root, { view });
    assert.equal(result.candidates.find((candidate) => candidate.candidateId === "example").status, "POTENTIALLY_CONSUMED");
    fs.writeFileSync(path.join(x.root, "new.md"), "created after snapshot\n");
    view = commitSnapshot(x.root, "target created after candidate");
    result = inspectCandidateArtifactManifests(x.root, { view });
    assert.notEqual(result.candidates.find((candidate) => candidate.candidateId === "example").status, "POTENTIALLY_CONSUMED");
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});

test("source fingerprints are verified against baseSha and current creation/deletion is reported separately", () => {
  const x = setup();
  try {
    x.manifest.artifacts[0].sourceFingerprints = { "AGENTS.md": sha256("wrong baseline\n"), "new.md": null };
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    let result = inspectCandidateArtifactManifests(x.root);
    assert.equal(result.candidates.find((candidate) => candidate.candidateId === "example").status, "INTEGRITY_INVALID");
    assert.ok(result.findings.some((finding) => finding.includes("does not match baseSha")));

    x.manifest.artifacts[0].sourceFingerprints["AGENTS.md"] = sha256("source baseline\n");
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    fs.writeFileSync(path.join(x.root, "AGENTS.md"), "modified after base\n");
    fs.writeFileSync(path.join(x.root, "new.md"), "created after base\n");
    let view = commitSnapshot(x.root, "sources diverged from candidate base");
    result = inspectCandidateArtifactManifests(x.root, { view });
    assert.equal(result.findings.length, 0);
    const candidate = result.candidates.find((item) => item.candidateId === "example");
    assert.equal(candidate.status, "SOURCE_MODIFIED");
    assert.match(candidate.details.join(" "), /AGENTS\.md/);
    assert.match(candidate.details.join(" "), /new\.md/);

    fs.unlinkSync(path.join(x.root, "AGENTS.md"));
    view = commitSnapshot(x.root, "source deleted after candidate base");
    result = inspectCandidateArtifactManifests(x.root, { view });
    assert.equal(result.candidates.find((item) => item.candidateId === "example").status, "SOURCE_MODIFIED");
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});

test("Git snapshot rejects candidate artifacts stored as mode 120000 blobs", () => {
  const x = setup("candidates/update.patch");
  try {
    const linkText = "outside.patch";
    x.manifest.artifacts[0].sha256 = sha256(linkText);
    fs.writeFileSync(x.manifestPath, JSON.stringify(x.manifest));
    const symlinkPath = "documentation/specs/example/candidates/update.patch";
    const blob = git(x.root, ["hash-object", "-w", "--stdin"], { input: linkText });
    git(x.root, ["add", "documentation/specs/example/CANDIDATE.manifest.json"]);
    git(x.root, ["update-index", "--add", "--cacheinfo", `120000,${blob},${symlinkPath}`]);
    git(x.root, ["commit", "-m", "snapshot with symlink candidate"]);
    const snapshotSha = git(x.root, ["rev-parse", "HEAD"]);
    const view = createGitRepositoryView(snapshotSha, x.root);
    assert.equal(view.isSymlink(symlinkPath), true);
    const result = inspectCandidateArtifactManifests(x.root, { view });
    assert.ok(result.findings.some((finding) => finding.includes("symlink in artifact path")));
  } finally { fs.rmSync(x.root, { recursive: true, force: true }); }
});
