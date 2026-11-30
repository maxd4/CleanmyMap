import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { computeConfigurationFingerprint } from "../checks/coverage-evidence.mjs";
import { COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT } from "../checks/coverage-policy.mjs";

import {
  composeIncrementalCoverageReports,
  evaluateSmallDiffExemption,
  getCumulativeGitDiffStats,
  hasPriorCoverageDeficit,
  writeIncrementalCoverageReports,
} from "./incremental-web-coverage.mjs";
import { buildTargetedWebScope } from "./coverage-publication.mjs";

function tempGitRepo() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "incremental-coverage-git-"));
  const run = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  run(["init", "--quiet"]);
  run(["config", "user.email", "coverage@example.invalid"]);
  run(["config", "user.name", "Coverage Test"]);
  fs.mkdirSync(path.join(root, "apps/web/src/lib"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps/web/src/lib/feature.ts"), "export const value = 1;\n");
  run(["add", "."]);
  run(["commit", "--quiet", "-m", "base"]);
  const baseSha = run(["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "apps/web/src/lib/feature.ts"), "export const value = 1;\n" + "// correction\n".repeat(30));
  run(["add", "."]);
  run(["commit", "--quiet", "-m", "first correction"]);
  fs.writeFileSync(path.join(root, "apps/web/src/lib/feature.ts"), "export const value = 1;\n" + "// correction\n".repeat(30) + "// second\n".repeat(20));
  run(["add", "."]);
  run(["commit", "--quiet", "-m", "second correction"]);
  return { root, baseSha, candidateSha: run(["rev-parse", "HEAD"]), run };
}

function row({ statements, lines = statements, branches = 0, functions = 0 }) {
  const metric = (covered, total) => ({ covered, total, skipped: 0, pct: total ? covered / total * 100 : 100 });
  return {
    statements: metric(statements, statements),
    branches: metric(branches, Math.max(branches, 0)),
    functions: metric(functions, Math.max(functions, 0)),
    lines: metric(lines, lines),
  };
}

function writeMeasurement(root, id, file, coverageRow, testPath) {
  const measurementRoot = path.join(root, `measure-${id}`);
  fs.mkdirSync(measurementRoot, { recursive: true });
  const summaryPath = path.join(measurementRoot, "summary.json");
  const lcovPath = path.join(measurementRoot, "lcov.info");
  fs.writeFileSync(summaryPath, JSON.stringify({ [file]: coverageRow, total: coverageRow }));
  fs.writeFileSync(lcovPath, `TN:\nSF:${file.replace(/^apps\/web\//, "")}\nDA:1,1\nLF:1\nLH:1\nend_of_record\n`);
  const testFiles = [{ path: testPath, sha256: "c".repeat(64) }];
  return {
    candidateSha: "a".repeat(40), baseSha: "b".repeat(40),
    summaryPath, lcovPath,
    summarySha256: createHash("sha256").update(fs.readFileSync(summaryPath)).digest("hex"),
    lcovSha256: createHash("sha256").update(fs.readFileSync(lcovPath)).digest("hex"),
    configurationFingerprint: "d".repeat(64), policyFingerprint: "e".repeat(64),
    testCount: 1, testFiles,
    files: [{ path: file, sourceSha256: "f".repeat(64), metrics: Object.fromEntries(
      ["statements", "branches", "functions", "lines"].map((name) => [name, { covered: coverageRow[name].covered, total: coverageRow[name].total }]),
    ) }],
  };
}

test("cumulative line count sums all commit additions and deletions, not the net or last commit", () => {
  const repository = tempGitRepo();
  try {
    const stats = getCumulativeGitDiffStats({ repositoryRoot: repository.root, baseRef: repository.baseSha, candidateSha: repository.candidateSha });
    assert.equal(stats.commitCount, 2);
    assert.equal(stats.added, 50);
    assert.equal(stats.deleted, 0);
    assert.equal(stats.total, 50);
    assert.equal(stats.files.length, 2);
    assert.equal(stats.files.every((entry) => entry.path === "apps/web/src/lib/feature.ts"), true);
  } finally { fs.rmSync(repository.root, { recursive: true, force: true }); }
});

test("a previously measured deficit in the same candidate range prevents an exemption", () => {
  const repository = tempGitRepo();
  try {
    const intermediateSha = repository.run(["rev-list", "--reverse", `${repository.baseSha}..${repository.candidateSha}`]).split(/\r?\n/)[0];
    const diagnosticPath = path.join(repository.root, "artifacts/coverage-publication", intermediateSha, "web/coverage-diagnostics.json");
    fs.mkdirSync(path.dirname(diagnosticPath), { recursive: true });
    fs.writeFileSync(diagnosticPath, JSON.stringify({
      candidate: { sha: intermediateSha, baseSha: repository.baseSha },
      outcome: { coverage: "DEFICIT" },
    }));
    assert.equal(hasPriorCoverageDeficit({ repositoryRoot: repository.root, baseSha: repository.baseSha, candidateSha: repository.candidateSha }), true);
  } finally { fs.rmSync(repository.root, { recursive: true, force: true }); }
});

test("the exemption accepts 99 lines and refuses 100, critical paths, binary changes and active deficits", () => {
  assert.equal(evaluateSmallDiffExemption({ diffStats: { total: 99, binaryFiles: 0 }, changedFiles: ["apps/web/src/lib/formatters/value.ts"] }).eligible, true);
  assert.deepEqual(evaluateSmallDiffExemption({ diffStats: { total: 100, binaryFiles: 0 }, changedFiles: [] }).reason, "DIFF_AT_OR_ABOVE_100_LINES");
  assert.equal(evaluateSmallDiffExemption({ diffStats: { total: 2, binaryFiles: 0 }, changedFiles: ["apps/web/src/lib/auth/session.ts"] }).eligible, false);
  assert.equal(evaluateSmallDiffExemption({ diffStats: { total: 2, binaryFiles: 0 }, changedFiles: [], existingDeficit: true }).reason, "ACTIVE_DEFICIT_REMAINS_MANDATORY");
  assert.equal(evaluateSmallDiffExemption({ diffStats: { total: 2, binaryFiles: 1 }, changedFiles: [] }).reason, "BINARY_DIFF_NOT_EXEMPT");
  assert.equal(evaluateSmallDiffExemption({ diffStats: { total: 2, binaryFiles: 0, generatedOrLockfiles: 1 }, changedFiles: [] }).reason, "GENERATED_OR_LOCKFILE_CHANGE_NOT_EXEMPT");
});

test("composite coverage selects one whole row per file and recomputes exact disjoint totals", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "incremental-coverage-compose-"));
  try {
    const first = writeMeasurement(root, "one", "apps/web/src/lib/first.ts", row({ statements: 3, lines: 3 }), "apps/web/src/lib/first.test.ts");
    const second = writeMeasurement(root, "two", "apps/web/src/lib/second.ts", row({ statements: 2, lines: 2 }), "apps/web/src/lib/second.test.ts");
    const composite = composeIncrementalCoverageReports({ repositoryRoot: root, measurements: [first, second] });
    assert.equal(composite.summary.total.statements.total, 5);
    assert.equal(composite.summary.total.statements.covered, 5);
    assert.equal(composite.summary.total.lines.total, 5);
    assert.deepEqual(composite.files.map((entry) => entry.path), ["apps/web/src/lib/first.ts", "apps/web/src/lib/second.ts"]);
    assert.equal(composite.testFiles.length, 2);
    assert.match(composite.lcov, /SF:apps\/web\/src\/lib\/first\.ts/);
    assert.match(composite.lcov, /SF:apps\/web\/src\/lib\/second\.ts/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("composite coverage rejects duplicate files and altered source reports", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "incremental-coverage-invalid-"));
  try {
    const first = writeMeasurement(root, "one", "apps/web/src/lib/first.ts", row({ statements: 3, lines: 3 }), "apps/web/src/lib/first.test.ts");
    assert.throws(() => composeIncrementalCoverageReports({ repositoryRoot: root, measurements: [first, first] }), /repeats a source file/);
    fs.appendFileSync(first.summaryPath, " ");
    assert.throws(() => composeIncrementalCoverageReports({ repositoryRoot: root, measurements: [first] }), /report changed after measurement/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("serialized incremental manifest preserves one compatible candidate and per-file provenance contract", () => {
  const repositoryRoot = process.cwd();
  const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const baseSha = execFileSync("git", ["rev-parse", `${candidateSha}^`], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const source = "apps/web/src/lib/authz.ts";
  const testPath = "apps/web/src/lib/authz.test.ts";
  const blobHash = (file) => createHash("sha256").update(execFileSync("git", ["show", `${candidateSha}:${file}`], { cwd: repositoryRoot, encoding: "buffer" })).digest("hex");
  const sourceSha256 = blobHash(source);
  const testSha256 = blobHash(testPath);
  const coverageRow = row({ statements: 1, lines: 1, branches: 0, functions: 0 });
  const sourceRecord = `SF:src/lib/authz.ts\nDA:1,1\nLF:1\nLH:1\nend_of_record`;
  const reportRoot = fs.mkdtempSync(path.join(os.tmpdir(), "incremental-coverage-manifest-contract-"));
  const input = writeMeasurement(reportRoot, "candidate", source, coverageRow, testPath);
  fs.writeFileSync(input.summaryPath, JSON.stringify({ [source]: coverageRow, total: coverageRow }));
  fs.writeFileSync(input.lcovPath, `TN:\n${sourceRecord}\n`);
  const updateHashes = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  input.candidateSha = candidateSha;
  input.baseSha = baseSha;
  input.summarySha256 = updateHashes(input.summaryPath);
  input.lcovSha256 = updateHashes(input.lcovPath);
  input.configurationFingerprint = computeConfigurationFingerprint({ repositoryRoot, candidateRef: candidateSha, scope: "web" });
  input.policyFingerprint = COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT;
  input.testFiles = [{ path: testPath, sha256: testSha256 }];
  input.files[0].sourceSha256 = sourceSha256;

  try {
    const composite = composeIncrementalCoverageReports({ repositoryRoot, measurements: [input] });
    composite.candidateSha = candidateSha;
    composite.baseSha = baseSha;
    composite.method = "vitest-related";
    const written = writeIncrementalCoverageReports({ repositoryRoot: reportRoot, composite });
    const manifest = JSON.parse(fs.readFileSync(written.testManifestPath, "utf8"));
    assert.equal(manifest.candidateSha, candidateSha);
    assert.equal(manifest.baseSha, baseSha);
    assert.equal(manifest.method, "vitest-related");
    assert.deepEqual(manifest.fileMeasurements, composite.files);
    assert.deepEqual(manifest.measurements, composite.measurements);
    assert.equal(typeof manifest.measurements[0].files[0], "object");
    assert.equal(manifest.measurements[0].files[0].path, source);
    assert.equal(manifest.measurements[0].testFiles[0].sha256, testSha256);

    const scope = buildTargetedWebScope({
      repositoryRoot,
      reportRoot,
      candidateSha,
      baseSha,
      exactChangedFiles: [source],
      summary: composite.summary,
    });
    assert.equal(scope.candidateSha, candidateSha);
    assert.equal(scope.instrumentedFiles[0].measurement.sourceSha256, sourceSha256);
    assert.deepEqual(scope.measurements[0].files, composite.measurements[0].files);
  } finally {
    fs.rmSync(reportRoot, { recursive: true, force: true });
  }
});
