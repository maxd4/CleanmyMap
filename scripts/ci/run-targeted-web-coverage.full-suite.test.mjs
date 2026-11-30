import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { runTargetedWebCoverage } from "./run-targeted-web-coverage.mjs";

const candidateSha = "a".repeat(40);
const baseSha = "b".repeat(40);

test("FULL runs Vitest even when only a targeted behavioral proof is reusable", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-full-suite-"));
  const reportPath = path.join(root, "coverage", "coverage-related-results.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify({
    success: true,
    numTotalTests: 1,
    numPassedTests: 1,
    numFailedTests: 0,
    testResults: [{ name: "src/lib/sample.test.ts", status: "passed", assertionResults: [] }],
  }));

  let vitestCalls = 0;
  let gateCalls = 0;
  try {
    const context = await runTargetedWebCoverage({
      root,
      argv: [`--base-ref=${baseSha}`, "--full-suite"],
      env: {},
      dependencies: {
        gitText: (_args) => candidateSha,
        resolveRuntimeFiles: () => ["src/lib/sample.ts"],
        verifyBehavioralValidationProof: () => ({
          verified: true,
          proof: { method: "vitest-related", testCount: 1, testFiles: [] },
        }),
        runVitest: (options) => {
          vitestCalls += 1;
          assert.equal(options.fullSuite, true);
          return { reportPath, startedAt: Date.now() - 100, exitCode: 0, launchFailed: false, priorReportStats: new Map() };
        },
        runCoveragePublicationGate: (options) => { gateCalls += 1; assert.equal(options.forceFullWeb, true); return { status: "OBSERVE" }; },
        readCoverageInsights: () => null,
        persistDiagnostic: () => null,
      },
    });

    assert.equal(vitestCalls, 1);
    assert.equal(gateCalls, 1);
    assert.equal(context.method, "vitest-full");
    assert.equal(context.testExecution.status, "PASS");
    assert.equal(context.testExecution.reused, undefined);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("FULL with active V8 enforces fresh global evidence and never composes a small diff", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coverage-full-global-"));
  const coverageRoot = path.join(root, "apps/web/coverage");
  fs.mkdirSync(coverageRoot, { recursive: true });
  const reportPath = path.join(root, "coverage-related-results.json");
  fs.writeFileSync(reportPath, JSON.stringify({
    success: true, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
    testResults: [{ name: path.join(root, "apps/web/src/lib/sample.test.ts"), status: "passed", assertionResults: [] }],
  }));
  const globalReports = [
    ["coverage-summary.json", "{\"total\":{}}"],
    ["lcov.info", "TN:\n"],
    ["coverage-final.json", "{}"],
  ];
  let coverageEnabled = false;
  let gateInput = null;
  let evidenceWrites = 0;
  let publicationProofWrites = 0;
  try {
    const context = await runTargetedWebCoverage({
      root,
      argv: [`--base-ref=${baseSha}`, "--full-suite"],
      env: {},
      dependencies: {
        coveragePolicy: { suspension: { active: false }, scopes: { web: { domains: { business: { state: "ENFORCE" } } } } },
        gitText: (_args) => candidateSha,
        resolveRuntimeFiles: () => ["src/lib/sample.ts"],
        getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts"],
        getCumulativeGitDiffStats: () => ({ added: 50, deleted: 49, total: 99, binaryFiles: 0, generatedOrLockfiles: 0 }),
        verifyBehavioralValidationProof: () => ({ verified: false }),
        runVitest: (options) => {
          coverageEnabled = options.coverageEnabled;
          for (const [file, contents] of globalReports) fs.writeFileSync(path.join(coverageRoot, file), contents);
          return {
            reportPath, startedAt: Date.now() - 100, exitCode: 0, launchFailed: false,
            priorReportStats: new Map(), coverageGenerated: true,
          };
        },
        createTestManifest: () => ({ schemaVersion: 1, candidateSha, baseSha, method: "vitest-full", success: true, testCount: 1,
          testFiles: [{ path: "apps/web/src/lib/sample.test.ts", sha256: "c".repeat(64) }] }),
        writeBehavioralValidationProof: () => {},
        writeCoverageEvidence: () => { evidenceWrites += 1; },
        writeCoveragePublicationProof: () => { publicationProofWrites += 1; },
        runCoveragePublicationGate: (options) => { gateInput = options; return { status: "PASS" }; },
        readCoverageInsights: () => null,
        persistDiagnostic: () => null,
      },
    });
    assert.equal(coverageEnabled, true);
    assert.equal(context.coverageMode, "FULL_GLOBAL");
    assert.equal(context.coverageExemption, null);
    assert.equal(context.gateStatus, "PASS");
    assert.equal(context.proofStatus, "VALID_GLOBAL");
    assert.equal(evidenceWrites, 1);
    assert.equal(publicationProofWrites, 1);
    assert.equal(gateInput.forceFullWeb, true);
    assert.deepEqual(globalReports.map(([file, contents]) => fs.readFileSync(path.join(coverageRoot, file), "utf8")), globalReports.map(([, contents]) => contents));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
