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
        runCoveragePublicationGate: () => { gateCalls += 1; return { status: "OBSERVE" }; },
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
