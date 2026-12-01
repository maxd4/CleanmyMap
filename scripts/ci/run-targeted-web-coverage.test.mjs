import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { buildVitestArguments, escapeCoverageGlobPath } from "./targeted-web-coverage-command.mjs";
import { createTestManifest, normalizeVitestTestReportPaths, resolveVoluntaryZoneFiles } from "./run-targeted-web-coverage.mjs";

test("targeted Vitest paths and V8 includes use the derived src-relative file once", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/lib/reports/report.ts"] });

  assert.deepEqual(arguments_.slice(0, 3), ["vitest", "related", "src/lib/reports/report.ts"]);
  assert.ok(arguments_.includes(`--coverage.include=${escapeCoverageGlobPath("src/lib/reports/report.ts")}`));
  assert.ok(!arguments_.some((argument) => argument.includes("src/src/")));
});

test("targeted V8 escapes literal route-group parentheses", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/app/(app)/reports/page-orchestration.tsx"] });

  assert.deepEqual(arguments_.slice(1, 3), ["related", "src/app/(app)/reports/page-orchestration.tsx"]);
  assert.ok(arguments_.includes(`--coverage.include=${escapeCoverageGlobPath("src/app/(app)/reports/page-orchestration.tsx")}`));
});

test("FULL uses the global Vitest run and does not invent a changed-file allowlist", () => {
  const arguments_ = buildVitestArguments({ fullSuite: true, files: [] });

  assert.deepEqual(arguments_.slice(0, 2), ["vitest", "run"]);
  assert.ok(!arguments_.some((argument) => argument.startsWith("--coverage.include=")));
});

test("suspended V8 still runs targeted behavioral tests without a coverage provider", () => {
  const arguments_ = buildVitestArguments({ fullSuite: false, files: ["src/lib/reports/report.ts"], coverage: false });
  assert.deepEqual(arguments_.slice(0, 3), ["vitest", "related", "src/lib/reports/report.ts"]);
  assert.ok(!arguments_.includes("--coverage"));
  assert.ok(arguments_.includes("--reporter=json"));
});

test("the dynamic candidate report uses canonical source paths for durable behavioral proofs", () => {
  const report = normalizeVitestTestReportPaths({
    testResults: [
      { name: "C:/repo/artifacts/candidate/tree/apps/web/src/lib/actions/action.test.ts", status: "passed" },
      { name: "C:/repo/artifacts/candidate/tree/apps/web/node_modules/external.test.ts", status: "passed" },
      { name: "C:/external/foreign.test.ts", status: "passed" },
    ],
  }, {
    materializedRoot: "C:/repo/artifacts/candidate/tree",
    canonicalRoot: "C:/repo",
  });

  assert.equal(report.testResults[0].name, "C:/repo/apps/web/src/lib/actions/action.test.ts");
  assert.equal(report.testResults[1].name, "C:/repo/apps/web/node_modules/external.test.ts");
  assert.equal(report.testResults[2].name, "C:/external/foreign.test.ts");
});

test("the durable behavioral report stays available after its manifest is created", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-behavior-proof-"));
  try {
    const reportPath = path.join(root, "vitest-test-report.json");
    fs.mkdirSync(path.join(root, "apps/web/coverage"), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify({
      success: true,
      numTotalTests: 1,
      numPassedTests: 1,
      numFailedTests: 0,
      testResults: [{
        name: path.join(root, "apps/web/src/actions/action.test.ts"),
        status: "passed",
      }],
    }));

    const manifest = createTestManifest({
      reportPath,
      candidateSha: "a".repeat(40),
      baseSha: "b".repeat(40),
      method: "vitest-related",
      repositoryRoot: root,
      outputRoot: root,
      keepReport: true,
      blobHashFn: () => "c".repeat(64),
      execution: {
        status: "PASS",
        exitCode: 0,
        elapsedMs: 1,
        candidateTreeSha: "d".repeat(40),
        args: ["node_modules/vitest/vitest.mjs", "related", "src/actions/action.ts", "--run"],
        command: "node",
        cwd: "apps/web",
        selectedRuntimeFiles: ["apps/web/src/actions/action.ts"],
        environmentFingerprint: "e".repeat(64),
      },
    });

    assert.equal(manifest.testCount, 1);
    assert.equal(fs.existsSync(reportPath), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("la mesure volontaire accepte uniquement des fichiers runtime Web présents au candidat", () => {
  const calls = [];
  const files = resolveVoluntaryZoneFiles({
    requestedFiles: "apps/web/src/lib/actions/map.ts,src/components/actions/map.tsx",
    candidateSha: "a".repeat(40),
    blobHash: (sha, file) => { calls.push([sha, file]); return "hash"; },
  });
  assert.deepEqual(files, ["src/components/actions/map.tsx", "src/lib/actions/map.ts"]);
  assert.equal(calls.length, 2);
  assert.throws(() => resolveVoluntaryZoneFiles({ requestedFiles: "apps/web/src/lib/actions/map.test.ts", candidateSha: "a".repeat(40), blobHash: () => "hash" }), /outside instrumentable Web runtime/);
  assert.throws(() => resolveVoluntaryZoneFiles({ requestedFiles: "apps/web/src/lib/actions/missing.ts", candidateSha: "a".repeat(40), blobHash: () => { throw new Error("missing"); } }), /absent from candidate/);
});
