import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import test from "node:test";

import {
  COVERAGE_FINAL_RELATIVE_PATH,
  COVERAGE_LCOV_RELATIVE_PATH,
  COVERAGE_SUMMARY_RELATIVE_PATH,
  MOBILE_COVERAGE_EVIDENCE_RELATIVE_PATH,
  MOBILE_COVERAGE_LCOV_RELATIVE_PATH,
  MOBILE_COVERAGE_SUMMARY_RELATIVE_PATH,
  computeConfigurationFingerprint,
  computeCoverageSummaryHash,
  computeCoverageEnvironmentFingerprint,
  validateCoverageEvidence,
  writeCoverageEvidence,
} from "./coverage-evidence.mjs";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-evidence-"));
  fs.mkdirSync(path.join(root, "apps", "web", "coverage"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "web"), { recursive: true });
  fs.mkdirSync(path.join(root, "scripts", "checks"), { recursive: true });
  for (const relativePath of [
    "apps/web/vitest.config.mts",
    "apps/web/package.json",
    "package.json",
    "package-lock.json",
    "scripts/checks/coverage-policy.mjs",
    "scripts/checks/check-coverage.mjs",
    "scripts/checks/coverage-evidence.mjs",
  "scripts/checks/coverage-source-paths.mjs",
  ]) {
    const target = path.join(root, ...relativePath.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, relativePath, "utf8");
  }
  fs.writeFileSync(
    path.join(root, ...COVERAGE_SUMMARY_RELATIVE_PATH.split("/")),
    JSON.stringify({ total: { lines: { total: 1, covered: 1, pct: 100 } } }),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ...COVERAGE_LCOV_RELATIVE_PATH.split("/")), "TN:\nSF:src/example.ts\nDA:1,1\nend_of_record\n", "utf8");
  fs.writeFileSync(path.join(root, ".gitignore"), "apps/web/coverage/\n", "utf8");
  fs.writeFileSync(path.join(root, "candidate.txt"), "candidate", "utf8");
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture", "commit", "-qm", "fixture"], { cwd: root });
  return root;
}

function cleanup(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

function mobileFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-coverage-evidence-"));
  fs.mkdirSync(path.join(root, "apps", "mobile", "coverage"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "mobile"), { recursive: true });
  fs.mkdirSync(path.join(root, "scripts", "checks"), { recursive: true });
  for (const relativePath of [
    "apps/mobile/vitest.config.ts",
    "apps/mobile/package.json",
    "package.json",
    "package-lock.json",
    "scripts/checks/coverage-policy.mjs",
    "scripts/checks/check-coverage.mjs",
    "scripts/checks/coverage-evidence.mjs",
  "scripts/checks/coverage-source-paths.mjs",
  ]) {
    const target = path.join(root, ...relativePath.split("/"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, relativePath, "utf8");
  }
  fs.writeFileSync(
    path.join(root, ...MOBILE_COVERAGE_SUMMARY_RELATIVE_PATH.split("/")),
    JSON.stringify({ total: { lines: { total: 2, covered: 1, pct: 50 } } }),
    "utf8",
  );
  fs.writeFileSync(path.join(root, ...MOBILE_COVERAGE_LCOV_RELATIVE_PATH.split("/")), "TN:\nSF:src/example.ts\nDA:1,1\nend_of_record\n", "utf8");
  fs.writeFileSync(path.join(root, ".gitignore"), "apps/mobile/coverage/\n", "utf8");
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture", "commit", "-qm", "fixture"], { cwd: root });
  return root;
}

test("coverage evidence accepts the same candidate/configuration", () => {
  const root = fixture();
  try {
    writeCoverageEvidence({ repositoryRoot: root });
    assert.doesNotThrow(() => validateCoverageEvidence({ repositoryRoot: root }));
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    assert.doesNotThrow(() => validateCoverageEvidence({ repositoryRoot: root, expectedCandidateSha: candidateSha }));
    assert.throws(() => validateCoverageEvidence({ repositoryRoot: root, expectedCandidateSha: "f".repeat(40) }), /candidate mismatch/);
  } finally {
    cleanup(root);
  }
});

test("source identifiers and canonical summary hashes are stable across Windows, Linux, and moved roots", () => {
  const summary = (source) => ({
    total: { lines: { total: 1, covered: 1, pct: 100 } },
    [source]: { lines: { total: 1, covered: 1, pct: 100 } },
  });
  const windows = computeCoverageSummaryHash(summary("C:\\agent\\_work\\project\\apps\\web\\src\\feature.ts"), "C:\\agent\\_work\\project");
  const linux = computeCoverageSummaryHash(summary("/tmp/runner/work/project/apps/web/src/feature.ts"), "/tmp/runner/work/project");
  const moved = computeCoverageSummaryHash(summary("/mnt/relocated/apps/web/src/feature.ts"), "/mnt/relocated");
  assert.equal(windows, linux);
  assert.equal(linux, moved);
});

test("absolute coverage sources remain repository-relative when report roots are nested at apps/web", () => {
  const summary = (source) => ({
    total: { lines: { total: 1, covered: 1, pct: 100 } },
    [source]: { lines: { total: 1, covered: 1, pct: 100 } },
  });
  const windowsCandidate = computeCoverageSummaryHash(
    summary("C:\\agent\\_work\\project\\artifacts\\candidate\\tree\\apps\\web\\src\\feature.ts"),
    "C:\\agent\\_work\\project\\artifacts\\candidate\\tree\\apps\\web",
  );
  const linuxCandidate = computeCoverageSummaryHash(
    summary("/tmp/project/artifacts/candidate/tree/apps/web/src/feature.ts"),
    "/tmp/project/artifacts/candidate/tree/apps/web",
  );
  const relative = computeCoverageSummaryHash(summary("src/feature.ts"), "/tmp/unrelated/apps/web");
  assert.equal(windowsCandidate, linuxCandidate);
  assert.equal(linuxCandidate, relative);
});

test("summary source keys that collide after normalization are rejected", () => {
  const collision = {
    total: { lines: { total: 2, covered: 2, pct: 100 } },
    "src/feature.ts": { lines: { total: 1, covered: 1, pct: 100 } },
    "C:\\agent\\_work\\project\\apps\\web\\src\\feature.ts": { lines: { total: 1, covered: 1, pct: 100 } },
  };
  assert.throws(() => computeCoverageSummaryHash(collision, "C:\\agent\\_work\\project"), /collide after normalization/);
  assert.throws(() => computeCoverageSummaryHash(collision, "C:\\agent\\_work\\project", "web", 2), /collide after normalization/);
});

test("version 4 evidence binds coverage-final and remains valid after its report directory is moved", () => {
  const root = fixture();
  const movedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-report-moved-"));
  try {
    const coverageFinalPath = path.join(root, ...COVERAGE_FINAL_RELATIVE_PATH.split("/"));
    fs.writeFileSync(coverageFinalPath, JSON.stringify({ "src/feature.ts": { s: { 0: 0 } } }), "utf8");
    const evidence = writeCoverageEvidence({ repositoryRoot: root });
    assert.equal(evidence.schemaVersion, 4);
    assert.equal(evidence.sourcePathContract, "repository-relative-v1");
    assert.match(evidence.summaryRawSha256, /^[0-9a-f]{64}$/);
    assert.match(evidence.coverageFinalSha256, /^[0-9a-f]{64}$/);
    fs.mkdirSync(path.join(movedRoot, "apps", "web"), { recursive: true });
    fs.cpSync(path.join(root, "apps", "web", "coverage"), path.join(movedRoot, "apps", "web", "coverage"), { recursive: true });
    assert.doesNotThrow(() => validateCoverageEvidence({ repositoryRoot: root, reportRoot: movedRoot }));
    fs.writeFileSync(path.join(movedRoot, ...COVERAGE_FINAL_RELATIVE_PATH.split("/")), JSON.stringify({ altered: true }), "utf8");
    assert.throws(() => validateCoverageEvidence({ repositoryRoot: root, reportRoot: movedRoot }), /coverageFinalSha256/);
  } finally {
    cleanup(movedRoot);
    cleanup(root);
  }
});

test("raw summary report alteration is rejected even when its source normalizes identically", () => {
  const root = fixture();
  try {
    const summaryPath = path.join(root, ...COVERAGE_SUMMARY_RELATIVE_PATH.split("/"));
    const initial = {
      total: { lines: { total: 1, covered: 1, pct: 100 } },
      "src/example.ts": { lines: { total: 1, covered: 1, pct: 100 }, label: root },
    };
    fs.writeFileSync(summaryPath, JSON.stringify(initial), "utf8");
    const evidence = writeCoverageEvidence({ repositoryRoot: root });
    const altered = {
      total: initial.total,
      "/temporary/relocated/apps/web/src/example.ts": { ...initial["src/example.ts"] },
    };
    fs.writeFileSync(summaryPath, JSON.stringify(altered), "utf8");
    assert.equal(computeCoverageSummaryHash(initial, root), computeCoverageSummaryHash(altered, root));
    assert.throws(() => validateCoverageEvidence({ repositoryRoot: root }), /summaryRawSha256/);
    assert.match(evidence.summaryRawSha256, /^[0-9a-f]{64}$/);
  } finally {
    cleanup(root);
  }
});

test("historical schema version 2 remains explicitly readable", () => {
  const root = fixture();
  try {
    const generated = writeCoverageEvidence({ repositoryRoot: root });
    const summary = JSON.parse(fs.readFileSync(path.join(root, ...COVERAGE_SUMMARY_RELATIVE_PATH.split("/")), "utf8"));
    const stable = (value) => {
      if (Array.isArray(value)) return value.map(stable);
      if (value && typeof value === "object") {
        return Object.fromEntries(Object.keys(value).sort((left, right) => left.localeCompare(right, "en")).map((key) => [key, stable(value[key])]));
      }
      return typeof value === "string" ? value.replaceAll("\\", "/").replaceAll(root.replaceAll("\\", "/"), "<repository>") : value;
    };
    const evidence = {
      ...generated,
      schemaVersion: 2,
      configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot: root, contractVersion: 2 }),
      summarySha256: createHash("sha256").update(JSON.stringify(stable(summary))).digest("hex"),
    };
    delete evidence.sourcePathContract;
    delete evidence.summaryRawSha256;
    fs.writeFileSync(path.join(root, "apps", "web", "coverage", "coverage-evidence.json"), JSON.stringify(evidence) + "\n", "utf8");
    assert.doesNotThrow(() => validateCoverageEvidence({ repositoryRoot: root }));
  } finally {
    cleanup(root);
  }
});

test("Web coverage evidence binds the real Vitest MTS config to an exact Git candidate", () => {
  const root = fixture();
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const configurationFingerprint = computeConfigurationFingerprint({ repositoryRoot: root, candidateRef: sha });
    const evidence = writeCoverageEvidence({ repositoryRoot: root });

    assert.equal(evidence.gitHead, sha);
    assert.equal(evidence.configurationFingerprint, configurationFingerprint);
    assert.doesNotThrow(() => validateCoverageEvidence({
      repositoryRoot: root,
      expectedCandidateSha: sha,
      candidateRef: sha,
    }));

    fs.appendFileSync(path.join(root, "apps", "web", "vitest.config.mts"), "\n// candidate configuration change\n", "utf8");
    assert.throws(
      () => validateCoverageEvidence({ repositoryRoot: root }),
      /configurationFingerprint/,
    );
  } finally {
    cleanup(root);
  }
});

test("v3 fingerprints bind the canonical source-path normalizer while v2 remains historical", () => {
  const root = fixture();
  try {
    const pathNormalizer = path.join(root, "scripts", "checks", "coverage-source-paths.mjs");
    const v2Before = computeConfigurationFingerprint({ repositoryRoot: root, contractVersion: 2 });
    const v3Before = computeConfigurationFingerprint({ repositoryRoot: root, contractVersion: 3 });
    fs.appendFileSync(pathNormalizer, "\n// source identity behavior changed\n", "utf8");
    assert.equal(computeConfigurationFingerprint({ repositoryRoot: root, contractVersion: 2 }), v2Before);
    assert.notEqual(computeConfigurationFingerprint({ repositoryRoot: root, contractVersion: 3 }), v3Before);
  } finally {
    cleanup(root);
  }
});
test("coverage evidence rejects a changed candidate, configuration, or summary", () => {
  const root = fixture();
  try {
    writeCoverageEvidence({ repositoryRoot: root });
    fs.writeFileSync(path.join(root, "candidate.txt"), "changed candidate", "utf8");
    assert.throws(() => validateCoverageEvidence({ repositoryRoot: root }), /candidateFingerprint/);

    const configurationRoot = fixture();
    try {
      writeCoverageEvidence({ repositoryRoot: configurationRoot });
      fs.writeFileSync(path.join(configurationRoot, "package.json"), "changed", "utf8");
      assert.throws(() => validateCoverageEvidence({ repositoryRoot: configurationRoot }), /configurationFingerprint/);
    } finally {
      cleanup(configurationRoot);
    }

    const cleanRoot = fixture();
    try {
      writeCoverageEvidence({ repositoryRoot: cleanRoot });
      fs.writeFileSync(path.join(cleanRoot, ...COVERAGE_SUMMARY_RELATIVE_PATH.split("/")), "corrupt", "utf8");
      assert.throws(() => validateCoverageEvidence({ repositoryRoot: cleanRoot }), /evidence incomplete or unreadable/);
      fs.writeFileSync(path.join(cleanRoot, ...COVERAGE_SUMMARY_RELATIVE_PATH.split("/")), JSON.stringify({ total: {} }), "utf8");
      assert.throws(() => validateCoverageEvidence({ repositoryRoot: cleanRoot }), /summaryRawSha256/);
    } finally {
      cleanup(cleanRoot);
    }
  } finally {
    cleanup(root);
  }
});

test("missing coverage evidence cannot be treated as checker-only proof", () => {
  const root = fixture();
  try {
    assert.throws(() => validateCoverageEvidence({ repositoryRoot: root }), /evidence incomplete or unreadable/);
  } finally {
    cleanup(root);
  }
});

test("coverage evidence accepts a compatible producer and rejects a different consumer runtime", () => {
  const root = fixture();
  try {
    writeCoverageEvidence({ repositoryRoot: root });
    assert.doesNotThrow(() => validateCoverageEvidence({ repositoryRoot: root }));
    const evidencePath = path.join(root, ..."apps/web/coverage/coverage-evidence.json".split("/"));
    const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
    const producerEnvironment = {
      nodeVersion: "v24.22.1",
      environment: { ...process.env, TZ: "UTC" },
    };
    const consumerEnvironment = {
      nodeVersion: "v24.21.0",
      environment: { ...process.env, TZ: "Europe/Paris" },
    };
    const producerFingerprint = computeCoverageEnvironmentFingerprint(producerEnvironment);
    const consumerFingerprint = computeCoverageEnvironmentFingerprint(consumerEnvironment);
    assert.notEqual(producerFingerprint, consumerFingerprint);
    evidence.environmentFingerprint = producerFingerprint;
    fs.writeFileSync(evidencePath, `${JSON.stringify(evidence)}\n`, "utf8");

    assert.throws(
      () => validateCoverageEvidence({ repositoryRoot: root }),
      /environmentFingerprint/,
    );
  } finally {
    cleanup(root);
  }
});

test("mobile coverage evidence binds the candidate, mobile configuration, summary, and LCOV", () => {
  const root = mobileFixture();
  try {
    writeCoverageEvidence({ repositoryRoot: root, scope: "mobile" });
    const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    assert.doesNotThrow(() => validateCoverageEvidence({ repositoryRoot: root, scope: "mobile", expectedCandidateSha: candidateSha }));

    fs.appendFileSync(path.join(root, ...MOBILE_COVERAGE_LCOV_RELATIVE_PATH.split("/")), "TN:changed\n", "utf8");
    assert.throws(() => validateCoverageEvidence({ repositoryRoot: root, scope: "mobile" }), /lcovSha256/);

    const configurationRoot = mobileFixture();
    try {
      writeCoverageEvidence({ repositoryRoot: configurationRoot, scope: "mobile" });
      fs.appendFileSync(path.join(configurationRoot, "apps", "mobile", "vitest.config.ts"), "changed\n", "utf8");
      assert.throws(() => validateCoverageEvidence({ repositoryRoot: configurationRoot, scope: "mobile" }), /configurationFingerprint/);
    } finally {
      cleanup(configurationRoot);
    }

    assert.equal(path.join("apps", "mobile", "coverage", "coverage-evidence.json"), MOBILE_COVERAGE_EVIDENCE_RELATIVE_PATH);
  } finally {
    cleanup(root);
  }
});

test("rejects unsafe Git refs and redirected external report roots", (t) => {
  const root = fixture();
  try {
    assert.throws(
      () => computeConfigurationFingerprint({ repositoryRoot: root, candidateRef: "--upload-pack=evil" }),
      /Unsafe coverage candidate ref/,
    );
    const linkedRoot = path.join(path.dirname(root), `${path.basename(root)}-linked`);
    try {
      fs.symlinkSync(root, linkedRoot, "junction");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }
    writeCoverageEvidence({ repositoryRoot: root });
    assert.throws(
      () => validateCoverageEvidence({ repositoryRoot: root, reportRoot: linkedRoot }),
      /symbolic-link|redirected/,
    );
    fs.rmSync(linkedRoot, { recursive: true, force: true });
  } finally {
    cleanup(root);
  }
});
